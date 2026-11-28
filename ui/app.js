const FLAG_LABELS = {
  DECIMAL_TYPO_CORRUPTION: { text: "PREKLEP DESATINNEJ ČIARKY", cls: "b-amber" },
  RETROACTIVE_OZ_47A: { text: "§ 47a OZ RETROAKTÍVNA", cls: "b-red" },
  MISSING_EFFECTIVE_DATE: { text: "ÚČINNOSŤ 0000-00-00", cls: "b-amber" },
  MISSING_SUPPLIER_ICO: { text: "CHÝBA IČO DODÁVATEĽA", cls: "b-red" },
  HIGH_VAL_NO_UVO: { text: "CHÝBA ODKAZ ÚVO", cls: "b-amber" },
  AMENDMENT_OVER_15PCT: { text: "§ 18 ZVO DODATOK >15%", cls: "b-red" },
  DUPLICATE_SAME_AMOUNT: { text: "DUPLICITNÁ SUMA PÁRU", cls: "b-red" },
  MULTI_CONTRACT_SPLIT: { text: "VIAC ZMLÚV PÁRU", cls: "b-amber" },
};

let currentOverview = null;
let selectedCrzId = null;
let searchDebounce = null;

function fmtMoney(val) {
  if (val === null || val === undefined) return "–";
  return Number(val).toLocaleString("sk-SK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " €";
}

function fmtCompactEur(val) {
  const n = Number(val || 0);
  if (Math.abs(n) >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + " mld. €";
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(2) + " mil. €";
  return fmtMoney(n);
}

function esc(str) {
  const d = document.createElement("div");
  d.textContent = str == null ? "" : String(str);
  return d.innerHTML;
}

async function loadOverview() {
  const flag = document.getElementById("flag-select").value;
  const q = document.getElementById("search-input").value.trim();
  const params = new URLSearchParams({ flag, q });
  const res = await fetch(`/api/overview?${params.toString()}`);
  currentOverview = await res.json();
  renderHeaderAndStrip(currentOverview);
  renderContractsTable(currentOverview.contracts);
  renderSuppliersTable(currentOverview.top_suppliers);

  if (!selectedCrzId && currentOverview.contracts.length > 0) {
    inspectContract(currentOverview.contracts[0].crz_id);
  }
}

function renderHeaderAndStrip(ov) {
  const db = ov.db_summary;
  const gl = ov.grid_live;
  const latest = gl.latest || {};
  const z3g = gl.z3_audit || {};

  document.getElementById("hdr-db-meta").textContent =
    `data/tatrasyn.db • ${db.total_contracts.toLocaleString("sk-SK")} zmlúv • posledný sync: ${db.last_sync_at ? db.last_sync_at.slice(0, 19).replace("T", " ") + " UTC" : "–"}`;

  // Aktualizácia počtov vo výberovom filtri
  const fc = db.flag_counts || {};
  const sel = document.getElementById("flag-select");
  for (const opt of sel.options) {
    if (fc[opt.value] !== undefined) {
      const base = opt.textContent.replace(/\s*\(\d+\)$/, "");
      opt.textContent = `${base} (${fc[opt.value]})`;
    }
  }

  document.getElementById("c-count").textContent = db.total_contracts.toLocaleString("sk-SK");
  document.getElementById("c-clean").textContent = fmtCompactEur(db.clean_total_eur);
  document.getElementById("c-raw").textContent = fmtCompactEur(db.raw_total_eur);
  document.getElementById("c-corrupt").textContent = fmtCompactEur(db.corrupted_outlier_eur);
  document.getElementById("c-days-note").textContent =
    `Stiahnuté denné exporty crz.gov.sk: ${(db.days_ingested || []).join(", ")}`;

  // Živá sústava SR
  const hydroTotal =
    Number(latest.hydro_ror_mw || 0) +
    Number(latest.hydro_reservoir_mw || 0) +
    Number(latest.hydro_pumped_gen_mw || 0);

  document.getElementById("grid-ts").textContent = latest.ts_iso
    ? latest.ts_iso.slice(0, 16).replace("T", " ") + " UTC"
    : "";
  document.getElementById("g-load").textContent = latest.load_mw != null ? `${latest.load_mw.toFixed(0)} MW` : "–";
  document.getElementById("g-nuc").textContent = latest.nuclear_mw != null ? `${latest.nuclear_mw.toFixed(0)} MW (${z3g.nuclear_share_of_load_pct || 0}%)` : "–";
  document.getElementById("g-gas").textContent = latest.fossil_gas_mw != null ? `${latest.fossil_gas_mw.toFixed(0)} MW` : "–";
  document.getElementById("g-hydro").textContent = `${hydroTotal.toFixed(0)} MW`;
  const cb = Number(latest.cross_border_mw || 0);
  document.getElementById("g-cb").textContent = `${cb >= 0 ? "+" : ""}${cb.toFixed(0)} MW`;
  document.getElementById("g-price").textContent =
    latest.spot_price_eur_mwh != null ? `${latest.spot_price_eur_mwh.toFixed(2)} €/MWh` : "–";

  const n1El = document.getElementById("g-n1");
  if (z3g.verdict) {
    n1El.textContent = `${z3g.is_sat ? "SAT" : "UNSAT"} (${z3g.post_470mw_trip_headroom_mw >= 0 ? "+" : ""}${z3g.post_470mw_trip_headroom_mw} MW)`;
    n1El.style.color = z3g.is_sat ? "var(--green)" : "var(--red)";
  }

  document.getElementById("g-gas-cost").textContent = z3g.gas_marginal_cost_eur_per_h
    ? `Náklad paroplynu pri aktuálnej spotovej cene: ~${Number(z3g.gas_marginal_cost_eur_per_h).toLocaleString("sk-SK")} €/hod • 24h spread OKTE: ${gl.okte_24h_spread_eur_mwh} €/MWh`
    : "";

  renderGridChart(gl.series || []);
}

function renderGridChart(series) {
  const svg = document.getElementById("grid-chart");
  if (!series.length) {
    svg.innerHTML = "";
    return;
  }
  const W = 760;
  const H = 66;
  const pad = 4;

  const maxMw = Math.max(...series.map(s => Math.max(s.load_mw || 0, s.nuclear_mw || 0)), 4500);
  const prices = series.map(s => s.spot_price_eur_mwh).filter(v => v != null);
  const maxP = Math.max(...prices, 250);
  const minP = Math.min(...prices, 0);

  const xAt = i => (i / Math.max(1, series.length - 1)) * (W - 2 * pad) + pad;
  const yMw = v => H - pad - ((v || 0) / maxMw) * (H - 2 * pad);
  const yPr = v => H - pad - (((v || 0) - minP) / Math.max(1, maxP - minP)) * (H - 2 * pad);

  const loadPts = series.map((s, i) => `${xAt(i).toFixed(1)},${yMw(s.load_mw).toFixed(1)}`).join(" ");
  const nucPts = series.map((s, i) => `${xAt(i).toFixed(1)},${yMw(s.nuclear_mw).toFixed(1)}`).join(" ");
  const pricePts = series
    .map((s, i) => (s.spot_price_eur_mwh != null ? `${xAt(i).toFixed(1)},${yPr(s.spot_price_eur_mwh).toFixed(1)}` : null))
    .filter(Boolean)
    .join(" ");

  svg.innerHTML = `
    <polyline fill="none" stroke="#3fb950" stroke-width="1.5" points="${nucPts}" />
    <polyline fill="none" stroke="#e6eaf0" stroke-width="1.6" points="${loadPts}" />
    <polyline fill="none" stroke="#d29922" stroke-width="1.3" stroke-dasharray="3 2" points="${pricePts}" />
  `;
}

function renderContractsTable(rows) {
  const tbody = document.getElementById("contracts-tbody");
  if (!rows || !rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">Žiadne zmluvy nezodpovedajú zvolenému filtru.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const badges = (r.flags || []).map(f => {
      const meta = FLAG_LABELS[f] || { text: f, cls: "b-amber" };
      return `<span class="badge ${meta.cls}">${esc(meta.text)}</span>`;
    }).join("") || `<span class="badge b-green">SAT ČISTÉ</span>`;

    const pubDate = (r.datum_zverejnene || r.export_date || "").slice(0, 10);
    const selCls = r.crz_id === selectedCrzId ? "selected" : "";

    return `
      <tr class="${selCls}" data-id="${r.crz_id}">
        <td class="mono">${esc(pubDate)}</td>
        <td class="mono">#${r.crz_id}</td>
        <td title="${esc(r.buyer_name)}">
          ${esc(r.buyer_name || "–")}
          <span class="sub-line mono">IČO: ${esc(r.buyer_ico || "neuvedené")} • ${esc(r.predmet || "")}</span>
        </td>
        <td title="${esc(r.supplier_name)}">
          ${esc(r.supplier_name || "–")}
          <span class="sub-line mono">IČO: ${esc(r.supplier_ico || "CHÝBA")}</span>
        </td>
        <td class="num">${fmtMoney(r.suma_spolu)}</td>
        <td>${badges}</td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("tr[data-id]").forEach(tr => {
    tr.addEventListener("click", () => {
      const cid = Number(tr.getAttribute("data-id"));
      inspectContract(cid);
    });
  });
}

function renderSuppliersTable(suppliers) {
  const tbody = document.getElementById("suppliers-tbody");
  tbody.innerHTML = (suppliers || []).map(s => `
    <tr data-sup-ico="${esc(s.sup_ico)}">
      <td class="mono">${esc(s.sup_ico)}</td>
      <td>${esc(s.sup_name || "–")}</td>
      <td class="num">${s.contract_count}</td>
      <td class="num">${s.distinct_buyers}</td>
      <td class="num">${fmtMoney(s.total_eur)}</td>
    </tr>
  `).join("");

  tbody.querySelectorAll("tr[data-sup-ico]").forEach(tr => {
    tr.addEventListener("click", () => {
      const ico = tr.getAttribute("data-sup-ico");
      if (ico && ico !== "CHÝBA_IČO") {
        document.getElementById("flag-select").value = "ALL";
        document.getElementById("search-input").value = ico;
        switchTab("contracts");
        loadOverview();
      }
    });
  });
}

async function inspectContract(crzId) {
  selectedCrzId = crzId;
  document.querySelectorAll("#contracts-tbody tr").forEach(tr => {
    tr.classList.toggle("selected", Number(tr.getAttribute("data-id")) === crzId);
  });

  const res = await fetch(`/api/contract/${crzId}`);
  if (!res.ok) return;
  const data = await res.json();
  const c = data.contract;
  const z3 = data.z3_audit;

  document.getElementById("ins-placeholder").classList.add("hidden");
  document.getElementById("ins-content").classList.remove("hidden");

  document.getElementById("d-id").textContent = `CRZ #${c.crz_id} (export ${c.export_date})`;
  document.getElementById("d-predmet").textContent = c.predmet || c.nazov || "(Bez názvu predmetu)";
  document.getElementById("d-crz-link").href = c.crz_url;

  document.getElementById("d-buyer").textContent = `${c.buyer_name || "–"} [IČO: ${c.buyer_ico || "chýba"}]`;
  document.getElementById("d-supplier").textContent = `${c.supplier_name || "–"} [IČO: ${c.supplier_ico || "CHÝBA"}]`;
  document.getElementById("d-suma-base").textContent = fmtMoney(c.suma_zmluva);
  document.getElementById("d-suma-total").textContent = fmtMoney(c.suma_spolu);
  document.getElementById("d-dates-pub").textContent = `${c.datum_podpisu || "–"} / ${c.datum_zverejnene || "–"}`;
  document.getElementById("d-date-eff").textContent = c.datum_ucinnost || "–";
  document.getElementById("d-druh").textContent = c.druh === 2 ? "Dodatok k zmluve (druh=2)" : "Zmluva (druh=1)";

  const uvoEl = document.getElementById("d-uvo");
  if (c.uvo_url) {
    uvoEl.innerHTML = `<a href="${esc(c.uvo_url)}" target="_blank" rel="noopener" class="ext-link">Zákazka v ÚVO ↗</a>`;
  } else {
    uvoEl.textContent = "Neuvedený v XML";
  }

  const badge = document.getElementById("d-z3-badge");
  badge.textContent = z3.verdict;
  badge.className = "badge " + (z3.is_sat ? "b-green" : "b-red");

  const coreList = document.getElementById("d-z3-core");
  if (z3.is_sat) {
    coreList.innerHTML = `<li style="color:var(--green)">Žiadny zo sledovaných invariantov (§ 47a OZ, § 18 ZVO, RPO IČO, desatinná integrita) nebol porušený.</li>`;
  } else {
    coreList.innerHTML = z3.unsat_core.map(item => `<li>${esc(item)}</li>`).join("");
  }
  document.getElementById("d-smtlib").textContent = z3.smtlib2;

  const relWrap = document.getElementById("d-related");
  const rel = data.related_pair_contracts || [];
  if (!rel.length) {
    relWrap.innerHTML = `<div class="muted">Pre zistenie párových väzieb chýba IČO jednej zo strán.</div>`;
  } else {
    relWrap.innerHTML = rel.map(item => `
      <div class="rel-item">
        <div style="display:flex;justify-content:space-between">
          <a href="${esc(item.crz_url)}" target="_blank" rel="noopener" class="ext-link">#${item.crz_id}</a>
          <span class="mono">${fmtMoney(item.suma_spolu)}</span>
        </div>
        <div class="muted" style="margin-top:2px">${esc(item.datum_zverejnene)} • ${esc(item.predmet || "")}</div>
      </div>
    `).join("");
  }
}

function switchTab(view) {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === view));
  document.getElementById("view-contracts").classList.toggle("hidden", view !== "contracts");
  document.getElementById("view-suppliers").classList.toggle("hidden", view !== "suppliers");
  document.getElementById("contract-filters").classList.toggle("hidden", view !== "contracts");
}

document.querySelectorAll(".tab").forEach(btn => {
  btn.addEventListener("click", () => switchTab(btn.dataset.view));
});

document.getElementById("flag-select").addEventListener("change", loadOverview);

document.getElementById("search-input").addEventListener("input", () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(loadOverview, 220);
});

document.getElementById("btn-toggle-smt").addEventListener("click", () => {
  document.getElementById("d-smtlib").classList.toggle("hidden");
});

document.getElementById("btn-sync").addEventListener("click", async () => {
  const btn = document.getElementById("btn-sync");
  const days = Number(document.getElementById("sync-days").value || 3);
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = "Sťahujem XML z crz.gov.sk + ENTSO-E...";
  try {
    await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days }),
    });
    selectedCrzId = null;
    await loadOverview();
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

loadOverview();

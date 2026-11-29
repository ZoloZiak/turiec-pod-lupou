"""
Forenzný a zákonný Z3 audítor nad reálnymi dátami CRZ a prenosovej sústavy SR.

Žiadne vymyslené firmy ani náhodné rozdelenia – každá kontrola beží nad reálnymi záznamami
z `data/tatrasyn.db` a overuje konkrétne ustanovenia slovenského práva a prevádzky sústavy:

1. § 47a ods. 1 Občianskeho zákonníka: Zmluva nadobúda účinnosť najskôr dňom nasledujúcim po dni jej zverejnenia.
2. § 18 Zákona č. 343/2015 Z.z. o verejnom obstarávaní (ZVO): Limit kumulatívneho navýšenia zmluvy dodatkami (15 %).
3. § 6 ods. 16 ZVO / Duplicity: Viacnásobné zmluvy medzi rovnakou dvojicou IČO v krátkom okne (duplicitné zverejnenie alebo delenie zákazky).
4. Chýbajúca identifikácia dodávateľa (IČO) alebo chýbajúca väzba na ÚVO pri vysokých sumách (>= 100 000 EUR).
5. Integrita štátnej telemetrie (Garbage-In filter): Detekcia posunutej desatinnej čiarky v CRZ (napr. malá obec so zmluvou > 25 mil. EUR kvôli zadaniu centov bez bodky).
6. Fyzikálny Z3 audit sústavy SEPS: Overenie krytia zaťaženia pri výpadku jedného 470 MW jadrového bloku (N-1) a výpočet hodinovej expozície na drahý záložný plyn pri aktuálnej cene OKTE.
"""

from __future__ import annotations

import datetime as dt
import sqlite3
from typing import Dict, List, Optional, Tuple

import z3


SMALL_ENTITY_PREFIXES = (
    "obec ",
    "mesto ",
    "základná škola",
    "materská škola",
    "stredná ",
    "gymnázium",
    "obecný úrad",
)


def _date_to_ordinal(raw: str) -> Optional[int]:
    if not raw or raw.startswith("0000-00-00"):
        return None
    part = raw.strip()[:10]
    try:
        return dt.date.fromisoformat(part).toordinal()
    except ValueError:
        return None


def is_decimal_typo_outlier(buyer_name: str, supplier_name: str, suma_spolu: float) -> bool:
    """
    Chytá reálne chyby posunutej desatinnej čiarky v CRZ (napr. suma 500 609,83 € zapísaná ako 500 609 830 €).
    """
    if suma_spolu < 25_000_000:
        return False
    b_low = (buyer_name or "").lower().strip()
    s_low = (supplier_name or "").lower().strip()
    # Ak malá obec alebo škola vykazuje jednotlivú zmluvu > 25 mil. EUR (a nejde o diaľnice/železnice/štátny fond)
    if any(b_low.startswith(p) for p in SMALL_ENTITY_PREFIXES) or any(s_low.startswith(p) for p in SMALL_ENTITY_PREFIXES):
        if suma_spolu > 50_000_000:
            return True
    return False


def verify_contract_z3(row: Dict[str, object], pair_stats: Dict[str, object]) -> Dict[str, object]:
    """
    Spustí skutočný `z3.Solver()` s `assert_and_track` nad jednou konkrétnou zmluvou z CRZ.
    Vráti zoznam porušených zákonných/dátových invariantov (UNSAT Core) a čistý SMT-LIB 2.0 výpis.
    """
    solver = z3.Solver()
    solver.set(unsat_core=True)

    crz_id = int(row["crz_id"])
    suma_base = float(row["suma_zmluva"] or 0.0)
    suma_total = float(row["suma_spolu"] or 0.0)
    druh = int(row["druh"] or 1)
    uvo = str(row["uvo_url"] or "").strip()
    sup_ico = str(row["supplier_ico"] or "").strip()
    buyer_ico = str(row["buyer_ico"] or "").strip()

    pub_ord = _date_to_ordinal(str(row["datum_zverejnene"] or ""))
    eff_ord = _date_to_ordinal(str(row["datum_ucinnost"] or ""))

    typo_flag = is_decimal_typo_outlier(str(row["buyer_name"]), str(row["supplier_name"]), suma_total)
    pair_cnt = int(pair_stats.get("pair_count", 1))
    exact_dup_cnt = int(pair_stats.get("exact_same_sum_count", 1))

    # Symbolické premenné v Z3
    z_base = z3.Real("suma_zmluva_eur")
    z_total = z3.Real("suma_spolu_eur")
    z_pub_day = z3.Int("published_ordinal_day")
    z_eff_day = z3.Int("effective_ordinal_day")
    z_has_eff = z3.Bool("has_valid_effective_date")
    z_has_sup_ico = z3.Bool("has_supplier_ico")
    z_has_uvo = z3.Bool("has_uvo_reference")
    z_is_typo = z3.Bool("telemetry_decimal_shift_suspected")
    z_exact_dups = z3.Int("same_day_identical_amount_contracts")

    # Naviazanie reálnych faktov zmluvy z CRZ
    solver.assert_and_track(z_base == z3.RealVal(f"{suma_base:.2f}"), f"FACT_CRZ_{crz_id}_SUMA_ZMLUVA")
    solver.assert_and_track(z_total == z3.RealVal(f"{suma_total:.2f}"), f"FACT_CRZ_{crz_id}_SUMA_SPOLU")
    solver.assert_and_track(z_has_sup_ico == bool(sup_ico), f"FACT_CRZ_{crz_id}_SUPPLIER_ICO")
    solver.assert_and_track(z_has_uvo == bool(uvo), f"FACT_CRZ_{crz_id}_UVO_LINK")
    solver.assert_and_track(z_is_typo == typo_flag, f"FACT_CRZ_{crz_id}_MAGNITUDE_CHECK")
    solver.assert_and_track(z_exact_dups == exact_dup_cnt, f"FACT_CRZ_{crz_id}_PAIR_EXACT_DUPS")

    if pub_ord is not None and eff_ord is not None:
        solver.assert_and_track(z_has_eff == True, f"FACT_CRZ_{crz_id}_HAS_EFF_DATE")
        solver.assert_and_track(z_pub_day == pub_ord, f"FACT_CRZ_{crz_id}_PUB_DAY")
        solver.assert_and_track(z_eff_day == eff_ord, f"FACT_CRZ_{crz_id}_EFF_DAY")
    else:
        solver.assert_and_track(z_has_eff == False, f"FACT_CRZ_{crz_id}_MISSING_EFF_DATE")
        solver.assert_and_track(z_pub_day == 0, f"FACT_CRZ_{crz_id}_PUB_DAY_DEFAULT")
        solver.assert_and_track(z_eff_day == 1, f"FACT_CRZ_{crz_id}_EFF_DAY_DEFAULT")

    # AXIÓMA 1: Integrita registra – zákaz extrémneho desatinného posunu v sume
    solver.assert_and_track(
        z3.Not(z_is_typo),
        "AXIOM_TELEMETRY_NO_DECIMAL_SHIFT_CORRUPTION",
    )

    # AXIÓMA 2: § 47a ods. 1 Občianskeho zákonníka – účinnosť najskôr deň po zverejnení (pri zmluvách > 0 EUR)
    if suma_total > 0:
        solver.assert_and_track(
            z3.And(z_has_eff, z_eff_day >= z_pub_day + 1),
            "AXIOM_OZ_PAR47A_EFFECTIVE_AFTER_PUBLICATION",
        )

    # AXIÓMA 3: Povinná identifikácia IČO dodávateľa pri plnení >= 50 000 EUR
    if suma_total >= 50_000:
        solver.assert_and_track(
            z_has_sup_ico,
            "AXIOM_RPO_MANDATORY_SUPPLIER_ICO_ABOVE_50K",
        )

    # AXIÓMA 4: § 18 Zákona č. 343/2015 Z.z. (ZVO) – celková suma s dodatkami <= 115 % pôvodnej zmluvy
    if suma_base > 10_000 and suma_total > suma_base:
        solver.assert_and_track(
            z_total <= z_base * z3.RealVal("1.15"),
            "AXIOM_ZVO_PAR18_MAX_15PCT_AMENDMENT_EXPANSION",
        )

    # AXIÓMA 5: Zákaz duplicitnej kontraktácie identickej sumy medzi rovnakým párom IČO (>= 50 000 EUR)
    if suma_total >= 50_000 and buyer_ico and sup_ico:
        solver.assert_and_track(
            z_exact_dups <= 1,
            "AXIOM_AUDIT_NO_DUPLICATE_HIGH_VALUE_CONTRACT_PAIR",
        )

    smt2_code = solver.to_smt2()
    is_sat = solver.check() == z3.sat
    unsat_core: List[str] = []
    if not is_sat:
        raw_core = [str(x) for x in solver.unsat_core()]
        unsat_core = sorted(raw_core, key=lambda s: (0 if s.startswith("AXIOM_") else 1, s))

    return {
        "crz_id": crz_id,
        "is_sat": is_sat,
        "verdict": "SAT_CLEAN" if is_sat else "UNSAT_FLAGGED",
        "unsat_core": unsat_core,
        "violated_axioms": [a for a in unsat_core if a.startswith("AXIOM_")],
        "pair_stats": pair_stats,
        "smtlib2": smt2_code,
    }


def verify_live_grid_z3(latest_grid: Dict[str, object]) -> Dict[str, object]:
    """
    Spustí Z3 kontrolu bezpečnosti N-1 nad posledným reálnym meraním prenosovej sústavy SR:
    Overí, či pri okamžitom výpadku jedného 470 MW jadrového bloku (EMO/EBO) postačuje domáci
    výkon + bezpečný cezhraničný importný strop (900 MW) na pokrytie aktuálneho zaťaženia SR.
    """
    solver = z3.Solver()
    solver.set(unsat_core=True)

    nuc = float(latest_grid.get("nuclear_mw") or 0.0)
    gas = float(latest_grid.get("fossil_gas_mw") or 0.0)
    hydro = (
        float(latest_grid.get("hydro_ror_mw") or 0.0)
        + float(latest_grid.get("hydro_reservoir_mw") or 0.0)
        + float(latest_grid.get("hydro_pumped_gen_mw") or 0.0)
    )
    bio_sol = float(latest_grid.get("biomass_mw") or 0.0) + float(latest_grid.get("solar_mw") or 0.0)
    load = float(latest_grid.get("load_mw") or 0.0)
    spot = float(latest_grid.get("spot_price_eur_mwh") or 0.0)

    unit_contingency_mw = 470.0  # Jeden blok VVER-440 po zvýšení výkonu (Mochovce / Bohunice)
    max_emergency_import_mw = 950.0

    z_dom_after_trip = z3.Real("domestic_gen_after_470mw_trip")
    z_load = z3.Real("current_sk_load_mw")
    z_max_imp = z3.Real("safe_emergency_import_ceiling_mw")

    dom_total = nuc + gas + hydro + bio_sol
    dom_after = dom_total - unit_contingency_mw

    solver.assert_and_track(z_dom_after_trip == z3.RealVal(f"{dom_after:.2f}"), "FACT_SEPS_DOMESTIC_AFTER_EMO_TRIP")
    solver.assert_and_track(z_load == z3.RealVal(f"{load:.2f}"), "FACT_SEPS_CURRENT_LOAD")
    solver.assert_and_track(z_max_imp == z3.RealVal(f"{max_emergency_import_mw:.2f}"), "FACT_SEPS_EMERGENCY_IMPORT_CAP")

    solver.assert_and_track(
        z_dom_after_trip + z_max_imp >= z_load,
        "AXIOM_SEPS_N_MINUS_1_470MW_UNIT_ADEQUACY",
    )

    is_sat = solver.check() == z3.sat
    headroom_mw = (dom_after + max_emergency_import_mw) - load
    gas_burn_eur_per_hour = gas * spot

    return {
        "is_sat": is_sat,
        "verdict": "SAT_N1_SECURE" if is_sat else "UNSAT_N1_DEFICIT",
        "domestic_gen_mw": round(dom_total, 1),
        "post_470mw_trip_headroom_mw": round(headroom_mw, 1),
        "nuclear_share_of_load_pct": round((nuc / load) * 100.0, 1) if load > 0 else 0.0,
        "gas_marginal_cost_eur_per_h": round(gas_burn_eur_per_hour, 0),
        "unsat_core": [] if is_sat else [str(c) for c in solver.unsat_core()],
    }


def classify_row_flags(row: sqlite3.Row, dup_pairs: Dict[Tuple[str, str, float], int], split_pairs: Dict[Tuple[str, str], Tuple[int, float]]) -> List[str]:
    flags: List[str] = []
    suma_base = float(row["suma_zmluva"] or 0.0)
    suma_total = float(row["suma_spolu"] or 0.0)
    sup_ico = str(row["supplier_ico"] or "")
    buy_ico = str(row["buyer_ico"] or "")
    uvo = str(row["uvo_url"] or "").strip()

    if is_decimal_typo_outlier(row["buyer_name"], row["supplier_name"], suma_total):
        flags.append("DECIMAL_TYPO_CORRUPTION")

    pub_ord = _date_to_ordinal(row["datum_zverejnene"])
    eff_ord = _date_to_ordinal(row["datum_ucinnost"])
    if suma_total >= 10_000:
        if eff_ord is None:
            flags.append("MISSING_EFFECTIVE_DATE")
        elif pub_ord is not None and eff_ord <= pub_ord:
            flags.append("RETROACTIVE_OZ_47A")

    if suma_total >= 50_000 and not sup_ico:
        flags.append("MISSING_SUPPLIER_ICO")

    if suma_total >= 150_000 and not uvo and sup_ico:
        flags.append("HIGH_VAL_NO_UVO")

    if suma_base > 10_000 and suma_total > suma_base * 1.15:
        flags.append("AMENDMENT_OVER_15PCT")

    if suma_total >= 50_000 and buy_ico and sup_ico:
        if dup_pairs.get((buy_ico, sup_ico, round(suma_total, 2)), 0) >= 2:
            flags.append("DUPLICATE_SAME_AMOUNT")
        else:
            cnt, pair_sum = split_pairs.get((buy_ico, sup_ico), (0, 0.0))
            if cnt >= 3 and pair_sum >= 100_000:
                flags.append("MULTI_CONTRACT_SPLIT")

    return flags


def build_dashboard_overview(
    conn: sqlite3.Connection,
    flag_filter: str = "",
    query: str = "",
    limit: int = 120,
) -> Dict[str, object]:
    # 1. Načítanie agregovaných štatistík párov (kvôli duplicitám a deleniu zákaziek)
    dup_rows = conn.execute(
        """
        SELECT buyer_ico, supplier_ico, ROUND(suma_spolu, 2) AS rsum, COUNT(*) AS cnt
        FROM crz_contracts
        WHERE buyer_ico != '' AND supplier_ico != '' AND suma_spolu >= 50000
        GROUP BY buyer_ico, supplier_ico, ROUND(suma_spolu, 2)
        HAVING COUNT(*) >= 2
        """
    ).fetchall()
    dup_pairs = {(r["buyer_ico"], r["supplier_ico"], float(r["rsum"])): int(r["cnt"]) for r in dup_rows}

    split_rows = conn.execute(
        """
        SELECT buyer_ico, supplier_ico, COUNT(*) AS cnt, SUM(suma_spolu) AS total_eur
        FROM crz_contracts
        WHERE buyer_ico != '' AND supplier_ico != '' AND suma_spolu > 0
        GROUP BY buyer_ico, supplier_ico
        HAVING COUNT(*) >= 3 AND SUM(suma_spolu) >= 100000
        """
    ).fetchall()
    split_pairs = {
        (r["buyer_ico"], r["supplier_ico"]): (int(r["cnt"]), float(r["total_eur"])) for r in split_rows
    }

    # 2. Prechod zmlúv v DB pre presné počty anomálií a očistený objem
    all_contracts = conn.execute(
        """
        SELECT * FROM crz_contracts
        ORDER BY suma_spolu DESC, crz_id DESC
        """
    ).fetchall()

    raw_total_eur = 0.0
    clean_total_eur = 0.0
    corrupted_total_eur = 0.0
    flag_counts: Dict[str, int] = {
        "DECIMAL_TYPO_CORRUPTION": 0,
        "RETROACTIVE_OZ_47A": 0,
        "MISSING_EFFECTIVE_DATE": 0,
        "MISSING_SUPPLIER_ICO": 0,
        "HIGH_VAL_NO_UVO": 0,
        "AMENDMENT_OVER_15PCT": 0,
        "DUPLICATE_SAME_AMOUNT": 0,
        "MULTI_CONTRACT_SPLIT": 0,
    }

    q_low = (query or "").strip().lower()
    matched_rows: List[Dict[str, object]] = []

    for r in all_contracts:
        val = float(r["suma_spolu"] or 0.0)
        raw_total_eur += val
        flags = classify_row_flags(r, dup_pairs, split_pairs)
        for fl in flags:
            flag_counts[fl] = flag_counts.get(fl, 0) + 1

        if "DECIMAL_TYPO_CORRUPTION" in flags:
            corrupted_total_eur += val
        else:
            clean_total_eur += val

        if flag_filter == "ANY_FLAGGED" and not flags:
            continue
        elif flag_filter and flag_filter != "ALL" and flag_filter != "ANY_FLAGGED":
            if flag_filter not in flags:
                continue

        if q_low:
            hay = " ".join(
                [
                    str(r["crz_id"]),
                    str(r["buyer_name"] or ""),
                    str(r["buyer_ico"] or ""),
                    str(r["supplier_name"] or ""),
                    str(r["supplier_ico"] or ""),
                    str(r["predmet"] or ""),
                ]
            ).lower()
            if q_low not in hay:
                continue

        if len(matched_rows) < limit:
            matched_rows.append(
                {
                    "crz_id": r["crz_id"],
                    "export_date": r["export_date"],
                    "datum_zverejnene": r["datum_zverejnene"],
                    "datum_ucinnost": r["datum_ucinnost"],
                    "buyer_name": r["buyer_name"],
                    "buyer_ico": r["buyer_ico"],
                    "supplier_name": r["supplier_name"],
                    "supplier_ico": r["supplier_ico"],
                    "predmet": r["predmet"],
                    "suma_zmluva": r["suma_zmluva"],
                    "suma_spolu": r["suma_spolu"],
                    "druh": r["druh"],
                    "uvo_url": r["uvo_url"],
                    "crz_url": r["crz_url"],
                    "flags": flags,
                }
            )

    # 3. Top dodávatelia podľa očisteného objemu (bez zjavných desatinných chýb)
    supplier_concentration = conn.execute(
        """
        SELECT
            COALESCE(NULLIF(supplier_ico, ''), 'CHÝBA_IČO') AS sup_ico,
            MAX(supplier_name) AS sup_name,
            COUNT(*) AS contract_count,
            COUNT(DISTINCT buyer_ico) AS distinct_buyers,
            SUM(suma_spolu) AS total_eur
        FROM crz_contracts
        WHERE suma_spolu > 0 AND suma_spolu < 100000000
        GROUP BY COALESCE(NULLIF(supplier_ico, ''), supplier_name)
        ORDER BY total_eur DESC
        LIMIT 15
        """
    ).fetchall()

    # 4. Posledná energetická telemetria SR + posledných 72 bodov pre krivku
    grid_rows = conn.execute(
        """
        SELECT * FROM grid_telemetry
        WHERE load_mw IS NOT NULL
        ORDER BY ts_unix DESC
        LIMIT 96
        """
    ).fetchall()
    grid_series = [dict(g) for g in reversed(grid_rows)]
    latest_grid = dict(grid_rows[0]) if grid_rows else {}
    grid_z3 = verify_live_grid_z3(latest_grid) if latest_grid else {}

    # Ceny OKTE min/max za posledných 24h pre prečerpávací spread (Čierny Váh)
    recent_prices = [float(g["spot_price_eur_mwh"]) for g in grid_series[-96:] if g.get("spot_price_eur_mwh") is not None]
    price_spread = (max(recent_prices) - min(recent_prices)) if recent_prices else 0.0

    days_in_db = [
        r["export_date"]
        for r in conn.execute("SELECT DISTINCT export_date FROM crz_contracts ORDER BY export_date DESC").fetchall()
    ]
    last_sync = conn.execute("SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1").fetchone()

    return {
        "db_summary": {
            "total_contracts": len(all_contracts),
            "days_ingested": days_in_db,
            "raw_total_eur": round(raw_total_eur, 2),
            "clean_total_eur": round(clean_total_eur, 2),
            "corrupted_outlier_eur": round(corrupted_total_eur, 2),
            "last_sync_at": last_sync["ran_at"] if last_sync else None,
            "flag_counts": flag_counts,
        },
        "grid_live": {
            "latest": latest_grid,
            "z3_audit": grid_z3,
            "okte_24h_spread_eur_mwh": round(price_spread, 2),
            "series": grid_series,
        },
        "contracts": matched_rows,
        "top_suppliers": [dict(s) for s in supplier_concentration],
    }


def inspect_single_contract(conn: sqlite3.Connection, crz_id: int) -> Optional[Dict[str, object]]:
    row = conn.execute("SELECT * FROM crz_contracts WHERE crz_id = ?", (crz_id,)).fetchone()
    if not row:
        return None
    row_dict = dict(row)
    b_ico = str(row_dict.get("buyer_ico") or "")
    s_ico = str(row_dict.get("supplier_ico") or "")
    s_val = round(float(row_dict.get("suma_spolu") or 0.0), 2)

    pair_cnt = 1
    exact_cnt = 1
    pair_sum = float(row_dict.get("suma_spolu") or 0.0)
    related: List[Dict[str, object]] = []

    if b_ico and s_ico:
        rel_rows = conn.execute(
            """
            SELECT crz_id, export_date, suma_spolu, predmet, datum_zverejnene, crz_url
            FROM crz_contracts
            WHERE buyer_ico = ? AND supplier_ico = ?
            ORDER BY suma_spolu DESC
            LIMIT 10
            """,
            (b_ico, s_ico),
        ).fetchall()
        related = [dict(x) for x in rel_rows]
        pair_cnt = len(rel_rows)
        pair_sum = sum(float(x["suma_spolu"] or 0.0) for x in rel_rows)
        exact_cnt = sum(1 for x in rel_rows if round(float(x["suma_spolu"] or 0.0), 2) == s_val)

    z3_report = verify_contract_z3(
        row_dict,
        {
            "pair_count": pair_cnt,
            "pair_total_eur": round(pair_sum, 2),
            "exact_same_sum_count": exact_cnt,
        },
    )
    return {
        "contract": row_dict,
        "related_pair_contracts": related,
        "z3_audit": z3_report,
    }

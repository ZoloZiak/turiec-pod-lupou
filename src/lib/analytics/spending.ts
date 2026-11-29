import { formatEur, formatEurCents, toAbsoluteUrl } from '@/lib/format';
import { effectiveAmount as eff } from '@/lib/transactions/amount';
import type { EntityRef, Transaction } from '@/lib/transactions/types';

/**
 * Analýzy výdavkov pre stránku /analyzy: trend po rokoch, decembrový zhon, index
 * rizikových vzorcov po organizáciách a automaticky nájdené anomálie.
 *
 * Čistá funkcia nad dátami z `/api/data`, bez Reactu, aby sa dala testovať.
 * Index je štatistický ukazovateľ, NIE dôkaz pochybenia.
 */

/** Minimálny počet zmlúv, aby mal index štatistický zmysel (menej = artefakt). */
export const MIN_TX_FOR_INDEX = 20;

export interface Anomaly {
  icon: "big" | "concentration" | "december" | "oneoff";
  title: string;
  detail: string;
  href?: string | null;
  hrefLabel?: string;
}

export type SpendingInput = {
  transactions: Pick<Transaction, "id" | "source_type" | "amount_eur" | "subject" | "date_published" | "source_url" | "buyer" | "supplier" | "is_income" | "superseded">[];
  entities: EntityRef[];
};

export function analyzeSpending(input: SpendingInput) {
  const entityIcos = new Set(input.entities.map((e) => e.ico));
  // Výdavky pre analýzy = CRZ ZMLUVY okrem príjmov. Faktúry (WEB_INVOICE) sú samostatná
  // vrstva a NErátame ich do trendov/koncentrácie/HHI — boli by dvojité počítanie (faktúra
  // je platba často v rámci zmluvy, ktorá už je započítaná). Analýzy sú o zmluvách mesta.
  const expenses = input.transactions.filter((t) => !t.is_income && t.source_type === "CRZ_CONTRACT");

  // 1) TREND po rokoch
  const yearMap = new Map<string, { total: number; count: number }>();
  for (const t of expenses) {
    const y = t.date_published?.slice(0, 4);
    if (!y) continue;
    const e = yearMap.get(y) || { total: 0, count: 0 };
    e.total += eff(t);
    e.count += 1;
    yearMap.set(y, e);
  }
  const trend = [...yearMap.entries()]
    .map(([rok, v]) => ({ rok, total: Math.round(v.total), count: v.count }))
    .sort((a, b) => a.rok.localeCompare(b.rok));

  // 2) DECEMBROVÝ ZHON po rokoch
  const december = trend.map(({ rok }) => {
    const decTotal = expenses
      .filter((t) => t.date_published?.slice(0, 4) === rok && t.date_published?.slice(5, 7) === "12")
      .reduce((s, t) => s + eff(t), 0);
    const yearTotal = yearMap.get(rok)?.total || 0;
    return { rok, dec: Math.round(decTotal), share: yearTotal ? (decTotal / yearTotal) * 100 : 0 };
  });

  // 3) INDEX per mestská organizácia (buyer je sledovaný subjekt)
  // KĽÚČOVÉ: rozlíš IN-HOUSE (dodávateľ = iný mestský podnik) od EXTERNÝCH.
  // Koncentrácia u vlastného podniku je legitímny vnútromestský transfer, NIE riziko —
  // HHI preto rátame LEN z externých dodávateľov.
  type OrgAgg = {
    ico: string; name: string; total: number; count: number; dec: number; big: number;
    extTotal: number; inhouseTotal: number;
    extSuppliers: Map<string, number>;
  };
  const orgs = new Map<string, OrgAgg>();
  for (const t of expenses) {
    const b = t.buyer;
    if (!b || !entityIcos.has(b.ico)) continue;
    const o = orgs.get(b.ico) || { ico: b.ico, name: b.name, total: 0, count: 0, dec: 0, big: 0, extTotal: 0, inhouseTotal: 0, extSuppliers: new Map() };
    const amt = eff(t);
    o.total += amt;
    o.count += 1;
    if (t.date_published?.slice(5, 7) === "12") o.dec += amt;
    if (amt >= 100000) o.big += 1;
    const isInhouse = t.supplier && entityIcos.has(t.supplier.ico);
    if (isInhouse) {
      o.inhouseTotal += amt;
    } else if (t.supplier) {
      o.extTotal += amt;
      o.extSuppliers.set(t.supplier.name, (o.extSuppliers.get(t.supplier.name) || 0) + amt);
    }
    orgs.set(b.ico, o);
  }
  const orgIndex = [...orgs.values()]
    .filter((o) => o.total > 0)
    .map((o) => {
      // HHI koncentrácie LEN externých dodávateľov (0–1); vyšší = menšia súťaž.
      const hhi = o.extTotal > 0
        ? [...o.extSuppliers.values()].reduce((s, v) => s + Math.pow(v / o.extTotal, 2), 0)
        : 0;
      const decShare = o.total ? o.dec / o.total : 0;
      const bigShare = o.count ? o.big / o.count : 0;
      const inhouseShare = o.total ? o.inhouseTotal / o.total : 0;
      // Index rizikových vzorcov 0–100 (transparentná lin. kombinácia; NIE obvinenie).
      const score = Math.round(Math.min(100, hhi * 55 + decShare * 30 + bigShare * 15));
      const topSupplier = [...o.extSuppliers.entries()].sort((a, b) => b[1] - a[1])[0] || ["—", 0];
      return {
        ...o,
        hhi,
        decShare: decShare * 100,
        bigShare: bigShare * 100,
        inhouseShare: inhouseShare * 100,
        score,
        topSupplierName: topSupplier[0],
        topSupplierShare: o.extTotal ? (topSupplier[1] / o.extTotal) * 100 : 0,
        // Index má zmysel len keď má org dosť EXTERNÝCH zmlúv (in-house netreba súťažiť).
        enoughData: o.extSuppliers.size > 0 && o.count >= MIN_TX_FOR_INDEX,
      };
    })
    .sort((a, b) => b.total - a.total);

  // 4) ANOMÁLIE (fakty, každá s overiteľným odkazom)
  const anomalies: Anomaly[] = [];

  // 4a) najväčšia jednotlivá zmluva (z efektívnych — superseded prepisy nerátame)
  const biggest = [...expenses].sort((a, b) => eff(b) - eff(a))[0];
  if (biggest) {
    anomalies.push({
      icon: "big",
      title: "Najväčšia jednotlivá zmluva",
      detail: `${formatEurCents(eff(biggest))} — ${biggest.supplier?.name || "neznámy dodávateľ"}. Predmet: ${biggest.subject?.slice(0, 90) || "—"}.`,
      href: toAbsoluteUrl(biggest.source_url),
      hrefLabel: "Otvoriť zmluvu v CRZ",
    });
  }

  // 4b) rok s najvyšším decembrovým zhonom
  const worstDec = [...december].filter((d) => d.share > 0).sort((a, b) => b.share - a.share)[0];
  if (worstDec && worstDec.share >= 20) {
    anomalies.push({
      icon: "december",
      title: `Koncoročný zhon v roku ${worstDec.rok}`,
      detail: `V decembri ${worstDec.rok} bolo zazmluvnených ${formatEur(worstDec.dec)} — ${worstDec.share.toFixed(0)} % výdavkov celého roka. Typický vzorec „minúť rozpočet do konca roka“.`,
    });
  }

  // 4c) najkoncentrovanejšia organizácia u EXTERNÝCH dodávateľov (s dostatkom dát)
  const mostConcentrated = orgIndex.filter((o) => o.enoughData).sort((a, b) => b.hhi - a.hhi)[0];
  if (mostConcentrated && mostConcentrated.topSupplierShare >= 30) {
    anomalies.push({
      icon: "concentration",
      title: "Najvyššia koncentrácia externých dodávateľov",
      detail: `${mostConcentrated.name}: ${mostConcentrated.topSupplierShare.toFixed(0)} % externých výdavkov smeruje k jednému súkromnému dodávateľovi (${mostConcentrated.topSupplierName}). Nižšia súťaž — nemusí byť pochybenie, ale stojí za pozornosť. Zmluvy s vlastnými mestskými podnikmi sa do tohto čísla nerátajú.`,
    });
  }

  // 4d) jednorazový veľký dodávateľ (1 zmluva, veľká suma)
  // Superseded prepisy nerátame ani do sumy, ani do počtu — inak by dodávateľ s jednou
  // zmluvou a viacerými dodatkami vyzeral ako viac zmlúv a vypadol by z detekcie.
  const supMap = new Map<string, { total: number; count: number; ico?: string }>();
  for (const t of expenses) {
    if (!t.supplier || t.superseded) continue;
    const s = supMap.get(t.supplier.name) || { total: 0, count: 0, ico: t.supplier.ico };
    s.total += eff(t);
    s.count += 1;
    supMap.set(t.supplier.name, s);
  }
  const oneOff = [...supMap.entries()]
    .filter(([, s]) => s.count === 1 && s.total >= 1000000)
    .sort((a, b) => b[1].total - a[1].total)[0];
  if (oneOff) {
    anomalies.push({
      icon: "oneoff",
      title: "Veľký jednorazový dodávateľ",
      detail: `${oneOff[0]} dostal ${formatEur(oneOff[1].total)} v jedinej zmluve a v databáze nemá žiadnu ďalšiu. Overte účel a súťaž.`,
      href: oneOff[1].ico ? `/dodavatel/${oneOff[1].ico}` : null,
      hrefLabel: "Profil dodávateľa",
    });
  }

  const totalExpenses = expenses.reduce((s, t) => s + eff(t), 0);
  return { trend, december, orgIndex, anomalies, totalExpenses, txCount: expenses.length };
}

export type SpendingAnalysis = ReturnType<typeof analyzeSpending>;

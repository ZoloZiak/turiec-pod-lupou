"use client";

import SiteNav from "@/components/SiteNav";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell,
} from "recharts";
import {
  LineChart as LineChartIcon, TrendingUp, CalendarClock, Gauge, Flame,
  ArrowUpRight, ExternalLink, Info, ShieldAlert, Trophy,
} from "lucide-react";
import { formatEur } from '@/lib/format';
import { analyzeSpending, MIN_TX_FOR_INDEX } from '@/lib/analytics/spending';
import type { DataResponse } from '@/lib/transactions/types';


export default function AnalyzyPage() {
  const [data, setData] = useState<DataResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/data");
        const json = await res.json();
        if (json.success) setData(json);
      } catch {
        /* prázdny stav nižšie */
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const analysis = useMemo(() => (data ? analyzeSpending(data) : null), [data]);

  return (
    <div className="min-h-screen bg-surface text-body font-sans pb-20">
      <SiteNav />
      {/* HEADER */}
      <header className="bg-card border-b border-line pt-10 pb-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <Link href="/" className="text-sm font-medium text-muted hover:text-body mb-4 block">
            &larr; Dashboard
          </Link>
          <h1 className="text-3xl sm:text-4xl font-extrabold flex items-center gap-3">
            <LineChartIcon className="w-9 h-9 text-emerald-400" aria-hidden="true" /> Analýzy a anomálie
          </h1>
          <p className="text-base sm:text-lg text-muted mt-4 max-w-3xl">
            Automatické štatistické analýzy z overených zmlúv (Centrálny register zmlúv). Vývoj výdavkov v čase,
            koncoročné zhony, koncentrácia dodávateľov a index rizikových vzorcov mestských organizácií.
            Každé číslo pochádza z dát, ktoré si viete overiť.
          </p>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 space-y-10">
        {loading || !analysis ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500" />
          </div>
        ) : (
          <>
            {/* SUHRN */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-card border border-line rounded-2xl p-6">
                <p className="text-xs font-bold uppercase tracking-widest text-muted mb-2">Analyzované výdavky</p>
                <div className="text-3xl font-black text-body">{formatEur(analysis.totalExpenses)}</div>
              </div>
              <div className="bg-card border border-line rounded-2xl p-6">
                <p className="text-xs font-bold uppercase tracking-widest text-muted mb-2">Zmlúv v analýze</p>
                <div className="text-3xl font-black text-body">{analysis.txCount.toLocaleString("sk-SK")}</div>
              </div>
              <div className="bg-card border border-line rounded-2xl p-6">
                <p className="text-xs font-bold uppercase tracking-widest text-muted mb-2">Sledovaných organizácií</p>
                <div className="text-3xl font-black text-body">{analysis.orgIndex.length}</div>
              </div>
            </div>

            {/* 1) TREND V ČASE */}
            <section className="bg-card border border-line rounded-2xl p-6 shadow-lg">
              <div className="flex items-center gap-2 mb-1">
                <TrendingUp className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                <h2 className="text-xl font-bold text-body">Vývoj výdavkov v čase</h2>
              </div>
              <p className="text-sm text-muted mb-6">
                Objem zazmluvnených výdavkov (mesto + podniky) podľa roku zverejnenia. Roky s neúplnými dátami
                na začiatku registra (2021–2022) majú prirodzene nižšie hodnoty.
              </p>
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analysis.trend} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line)" />
                    <XAxis dataKey="rok" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontWeight: 600 }} />
                    <YAxis
                      axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} width={70}
                      tickFormatter={(v) => `${(v / 1_000_000).toFixed(0)} M€`}
                    />
                    <Tooltip
                      cursor={{ stroke: "var(--line)" }}
                      contentStyle={{ borderRadius: 12, background: "var(--card)", border: "1px solid var(--line)", color: "var(--body)" }}
                      labelStyle={{ color: "var(--body)", fontWeight: 700 }}
                      formatter={(v, _n, p) => [`${formatEur(Number(v) || 0)} — ${((p?.payload as { count?: number })?.count ?? 0)} zmlúv`, "Výdavky"]}
                    />
                    <Area type="monotone" dataKey="total" stroke="#10b981" strokeWidth={2.5} fill="url(#trendFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* 2) DECEMBROVÝ ZHON */}
            <section className="bg-card border border-line rounded-2xl p-6 shadow-lg">
              <div className="flex items-center gap-2 mb-1">
                <CalendarClock className="w-5 h-5 text-purple-400" aria-hidden="true" />
                <h2 className="text-xl font-bold text-body">Koncoročný zhon (December)</h2>
              </div>
              <p className="text-sm text-muted mb-6">
                Aký podiel ročných výdavkov sa zazmluvní až v decembri. Vysoké hodnoty naznačujú dočerpávanie
                rozpočtu na konci roka — legitímne aj rizikové, preto stojí za pozornosť.
              </p>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.december} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line)" />
                    <XAxis dataKey="rok" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontWeight: 600 }} />
                    <YAxis
                      axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} width={45}
                      tickFormatter={(v) => `${v}%`} domain={[0, 100]}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--elevated)" }}
                      contentStyle={{ borderRadius: 12, background: "var(--card)", border: "1px solid var(--line)", color: "var(--body)" }}
                      labelStyle={{ color: "var(--body)", fontWeight: 700 }}
                      formatter={(v, _n, p) => [`${(Number(v) || 0).toFixed(0)} % (${formatEur((p?.payload as { dec?: number })?.dec ?? 0)})`, "Podiel decembra"]}
                    />
                    <Bar dataKey="share" radius={[6, 6, 0, 0]} barSize={44}>
                      {analysis.december.map((d, i) => (
                        <Cell key={i} fill={d.share >= 30 ? "#f87171" : d.share >= 15 ? "#fbbf24" : "#a78bfa"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* 3) INDEX RIZIKOVÝCH VZORCOV */}
            <section className="bg-card border border-line rounded-2xl p-6 shadow-lg">
              <div className="flex items-center gap-2 mb-1">
                <Gauge className="w-5 h-5 text-amber-400" aria-hidden="true" />
                <h2 className="text-xl font-bold text-body">Index rizikových vzorcov (podľa organizácie)</h2>
              </div>
              <div className="text-sm text-muted mb-5 flex gap-3 items-start bg-elevated/60 border border-line rounded-xl p-4">
                <Info className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
                <div>
                  <strong className="text-body">Ako čítať index:</strong> 0–100, kde vyššie číslo znamená viac
                  rizikových vzorcov v <em>štruktúre</em> zmlúv organizácie. Skladá sa z koncentrácie
                  <strong className="text-body"> externých</strong> dodávateľov (HHI, váha 55), koncoročného zhonu (30)
                  a podielu veľkých zmlúv nad 100&nbsp;tis.&nbsp;€ (15). Zmluvy medzi mestom a jeho vlastnými
                  podnikmi (in-house) sú z koncentrácie <strong className="text-body">vylúčené</strong> — je to
                  legitímny vnútromestský transfer, nie znak nižšej súťaže.
                  <span className="text-amber-300"> Toto NIE je dôkaz pochybenia</span> — je to štatistický ukazovateľ
                  na ďalšie skúmanie. Organizácie bez externých zmlúv alebo s menej než {MIN_TX_FOR_INDEX} zmluvami
                  index nedostávajú („málo dát“).
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-muted uppercase border-b border-line">
                    <tr>
                      <th className="px-3 py-3 font-medium">Organizácia</th>
                      <th className="px-3 py-3 font-medium text-right">Výdavky</th>
                      <th className="px-3 py-3 font-medium text-right">In-house</th>
                      <th className="px-3 py-3 font-medium text-right">Koncentr. (ext.)</th>
                      <th className="px-3 py-3 font-medium text-right">Zhon XII</th>
                      <th className="px-3 py-3 font-medium text-right">Veľké zml.</th>
                      <th className="px-3 py-3 font-medium text-right">Index</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {analysis.orgIndex.map((o) => {
                      const color = o.score >= 55 ? "text-red-400 bg-red-500/10 border-red-500/30"
                        : o.score >= 35 ? "text-amber-300 bg-amber-500/10 border-amber-500/30"
                        : "text-emerald-400 bg-emerald-500/10 border-emerald-500/30";
                      return (
                        <tr key={o.ico} className="hover:bg-elevated/50 transition-colors">
                          <td className="px-3 py-3">
                            <div className="font-semibold text-body">{o.name}</div>
                            <div className="text-xs text-muted mt-0.5">
                              {o.count} zmlúv{o.topSupplierName !== "—" && <> · top ext.: {o.topSupplierName} ({o.topSupplierShare.toFixed(0)} %)</>}
                              {!o.enoughData && <span className="ml-2 text-amber-400">· málo dát</span>}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-body">{formatEur(o.total)}</td>
                          <td className="px-3 py-3 text-right font-mono text-muted">{o.inhouseShare >= 1 ? `${o.inhouseShare.toFixed(0)} %` : "—"}</td>
                          <td className="px-3 py-3 text-right font-mono text-muted">{o.enoughData ? o.hhi.toFixed(2) : "—"}</td>
                          <td className="px-3 py-3 text-right font-mono text-muted">{o.decShare.toFixed(0)} %</td>
                          <td className="px-3 py-3 text-right font-mono text-muted">{o.big}</td>
                          <td className="px-3 py-3 text-right">
                            {o.enoughData ? (
                              <span className={`inline-block min-w-[2.5rem] font-bold px-2 py-1 rounded-lg border ${color}`}>
                                {o.score}
                              </span>
                            ) : (
                              <span className="text-muted text-xs">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 4) ANOMÁLIE */}
            <section>
              <div className="flex items-center gap-2 mb-5">
                <Flame className="w-5 h-5 text-red-400" aria-hidden="true" />
                <h2 className="text-xl font-bold text-body">Čo vyskočilo z dát</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {analysis.anomalies.map((a, i) => {
                  const Icon = a.icon === "big" ? Trophy : a.icon === "december" ? CalendarClock
                    : a.icon === "concentration" ? Gauge : ShieldAlert;
                  return (
                    <div key={i} className="bg-card border border-line rounded-2xl p-5 flex flex-col shadow-lg">
                      <div className="flex items-center gap-2 mb-2">
                        <Icon className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        <h3 className="font-bold text-body">{a.title}</h3>
                      </div>
                      <p className="text-sm text-muted flex-1">{a.detail}</p>
                      {a.href && (
                        <a
                          href={a.href}
                          target={a.href.startsWith("http") ? "_blank" : undefined}
                          rel="noreferrer"
                          className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-emerald-400 hover:text-emerald-300"
                        >
                          {a.hrefLabel}
                          {a.href.startsWith("http") ? <ExternalLink className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <p className="text-xs text-muted text-center pt-4">
              Analýzy sú generované automaticky z tabuľky zmlúv (CRZ). Ide o štatistické ukazovatele, nie o právne
              závery. Zdrojové dokumenty otvoríte cez odkazy na crz.gov.sk.
            </p>
          </>
        )}
      </main>
    </div>
  );
}

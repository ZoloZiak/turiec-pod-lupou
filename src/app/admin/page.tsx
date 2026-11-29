"use client";

import { useEffect, useState, useCallback } from "react";
import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import MergeTab from "./_components/MergeTab";
import EntitiesTab from "./_components/EntitiesTab";
import PdfsTab from "./_components/PdfsTab";
import PdfReviewTab from "./_components/PdfReviewTab";
import LogsTab from "./_components/LogsTab";
import DirectionTab from "./_components/DirectionTab";
import PromisesTab from "./_components/PromisesTab";
import type { EntityRow, LogEntry, PromiseItem, UnmappedEntity, WebPdf } from "./_lib/types";

type Tab = "merge" | "logs" | "pdf_logs" | "pdfs" | "entities" | "promises" | "direction";

const TABS: { id: Tab; label: string; active: string; idle: string; extra?: string }[] = [
  { id: "merge", label: "Spájanie entít", active: "border-blue-600 text-blue-600", idle: "border-transparent text-muted hover:text-body" },
  { id: "entities", label: "Všetky firmy (Zoznam)", active: "border-indigo-600 text-indigo-600", idle: "border-transparent text-muted hover:text-body" },
  { id: "pdfs", label: "Vyťažené PDF Faktúry", active: "border-emerald-600 text-emerald-600", idle: "border-transparent text-muted hover:text-body" },
  { id: "pdf_logs", label: "Nevyriešené PDF (Logy)", active: "border-amber-600 text-amber-600", idle: "border-transparent text-muted hover:text-body" },
  { id: "logs", label: "Audítorské Logy", active: "border-line text-body", idle: "border-transparent text-muted hover:text-body" },
  { id: "direction", label: "Smer transakcií", active: "border-teal-600 text-teal-600", idle: "border-transparent text-muted hover:text-body" },
  { id: "promises", label: "Sľubomer →", active: "border-amber-500 text-amber-500", idle: "border-transparent text-amber-600 hover:text-amber-700", extra: " ml-auto" },
];

export default function AdminPage() {
  const [unmapped, setUnmapped] = useState<UnmappedEntity[]>([]);
  const [loading, setLoading] = useState(true);

  // Authentication
  const [password, setPassword] = useState("");
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  // Admin API auth: heslo == ADMIN_PASSWORD (server-side v /api/admin/*).
  // Posiela sa ako Bearer pri KAZDOM admin volani. Heslo drzime len v pamati
  // (state), nikdy nie v bundli/localStorage.
  const authHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> => ({
      Authorization: `Bearer ${password}`,
      ...(extra || {}),
    }),
    [password]
  );

  // Tabs & Logs
  const [activeTab, setActiveTab] = useState<Tab>("merge");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [promises, setPromises] = useState<PromiseItem[]>([]);
  const [allEntities, setAllEntities] = useState<EntityRow[]>([]);
  const [webPdfs, setWebPdfs] = useState<WebPdf[]>([]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/unmapped', { headers: authHeaders() });
      if (res.status === 401) { setIsAuthenticated(false); alert("Neplatné heslo (401)."); return; }
      const json = await res.json();
      if (json.success) {
        setUnmapped(json.unmapped);
      }
      
      const logsRes = await fetch('/api/admin/logs', { headers: authHeaders() });
      const logsJson = await logsRes.json();
      if (logsJson.success) {
        setLogs(logsJson.logs);
      }

      const dashRes = await fetch('/api/admin/dashboard', { headers: authHeaders() });
      const dashJson = await dashRes.json();
      if (dashJson.success) {
        setAllEntities(dashJson.entities);
        setWebPdfs(dashJson.pdfs);
      }

      const promRes = await fetch('/api/admin/promises', { headers: authHeaders() });
      const promJson = await promRes.json();
      if (promJson.success) {
        setPromises(promJson.promises);
      }
    } catch (e) {
      console.error("Failed to fetch data", e);
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchData();
    }
  }, [isAuthenticated, fetchData]);


  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    // Overenie robi SERVER: heslo sa posle ako Bearer pri prvom fetchi.
    // Ak je nespravne, /api/admin/* vrati 401 a fetchData odhlasi (alert).
    if (password) {
      setIsAuthenticated(true);
    } else {
      alert("Zadajte heslo!");
    }
  };

  return (
    <div className="min-h-screen bg-surface text-body font-sans p-8">
      {!isAuthenticated ? (
        <div className="max-w-md mx-auto mt-20 bg-card p-8 rounded-2xl shadow-sm border border-line">
          <h2 className="text-2xl font-bold text-center mb-6">Administrácia</h2>
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-body mb-1">Heslo</label>
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-line rounded-lg px-4 py-2 focus:ring-2 focus:ring-blue-500 outline-none"
                placeholder="Zadajte heslo..."
              />
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white font-semibold py-2 rounded-lg hover:bg-blue-700">
              Vstúpiť
            </button>
          </form>
        </div>
      ) : (
        <div className="max-w-6xl mx-auto">
          <header className="mb-8">
            <div className="mb-4">
              <Link href="/" className="text-sm font-medium text-blue-600 hover:underline">
                &larr; Späť na Dashboard
              </Link>
            </div>
            <h1 className="text-3xl font-bold text-body flex items-center gap-2">
              <AlertTriangle className="text-amber-500 w-8 h-8" />
              Riadiace centrum (Krtko)
            </h1>
          </header>

          <div className="flex gap-4 border-b border-line mb-6 flex-wrap">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`pb-3 font-medium text-sm border-b-2 transition-colors${t.extra ?? ""} ${activeTab === t.id ? t.active : t.idle}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {loading && (
            <div className="flex justify-center p-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            </div>
          )}

          {!loading && activeTab === "merge" && (
            <MergeTab unmapped={unmapped} authHeaders={authHeaders} onMerged={(id) => setUnmapped((prev) => prev.filter((e) => e.id !== id))} />
          )}

          {!loading && activeTab === "entities" && <EntitiesTab allEntities={allEntities} />}

          {!loading && activeTab === "pdfs" && <PdfsTab webPdfs={webPdfs} />}

          {!loading && activeTab === "pdf_logs" && (
            <PdfReviewTab logs={logs} authHeaders={authHeaders} onResolved={(id) => setLogs((prev) => prev.filter((l) => l.id !== id))} />
          )}

          {!loading && activeTab === "logs" && <LogsTab logs={logs} />}

          {activeTab === "direction" && <DirectionTab authHeaders={authHeaders} />}

          {!loading && activeTab === "promises" && (
            <PromisesTab promises={promises} authHeaders={authHeaders} onChanged={fetchData} />
          )}

        </div>
      )}
    </div>
  );
}

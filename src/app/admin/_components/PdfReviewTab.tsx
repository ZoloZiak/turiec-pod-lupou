"use client";

import { useState } from "react";
import type { AuthHeaders, LogEntry } from "../_lib/types";

/** PDF, ktoré parser nevedel prečítať: admin doplní IČO, názov a sumu ručne. */
export default function PdfReviewTab({
  logs,
  authHeaders,
  onResolved,
}: {
  logs: LogEntry[];
  authHeaders: AuthHeaders;
  onResolved: (logId: string) => void;
}) {
  const [resolvingPdfId, setResolvingPdfId] = useState<string | null>(null);
  const [pdfData, setPdfData] = useState({ ico: "", name: "", amount: "" });

  const handleResolvePdf = async (log: LogEntry) => {
    if (!pdfData.ico || !pdfData.amount || !pdfData.name) {
      alert("Vyplňte IČO, Názov a Sumu.");
      return;
    }
    
    setResolvingPdfId(log.id);
    try {
      const res = await fetch('/api/admin/resolve-pdf', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          logId: log.id,
          ico: pdfData.ico,
          name: pdfData.name,
          amount: pdfData.amount,
          url: log.parsed_data?.url
        })
      });
      const json = await res.json();
      if (json.success) {
        onResolved(log.id);
        setResolvingPdfId(null);
        setPdfData({ ico: "", name: "", amount: "" });
      } else {
        alert("Chyba: " + json.error);
        setResolvingPdfId(null);
      }
    } catch (e) {
      console.error("Resolve error:", e);
      alert("Chyba pri ukladaní PDF faktúry.");
      setResolvingPdfId(null);
    }
  };

  return (
    <div className="bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
      <table className="w-full text-sm text-left">
        <thead className="bg-amber-50 border-b border-amber-100 text-amber-800 uppercase text-xs">
          <tr>
            <th className="px-6 py-4">Dátum</th>
            <th className="px-6 py-4">Neznáme PDF (URL)</th>
            <th className="px-6 py-4">Náhľad vyťaženého textu</th>
            <th className="px-6 py-4 text-right">Akcia</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {logs.filter(log => log.source === 'MANUAL_REVIEW_NEEDED').length === 0 ? (
            <tr>
              <td colSpan={4} className="px-6 py-8 text-center text-muted">Všetky PDF boli úspešne prečítané. Žiadne nečakajú na kontrolu.</td>
            </tr>
          ) : logs.filter(log => log.source === 'MANUAL_REVIEW_NEEDED').map(log => (
            <tr key={log.id} className="hover:bg-amber-50/30 transition-colors">
              <td className="px-6 py-4 whitespace-nowrap text-muted text-xs">
                {new Date(log.created_at).toLocaleString('sk-SK')}
              </td>
              <td className="px-6 py-4">
                <a href={log.parsed_data?.url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline font-medium break-all text-xs">
                  {log.parsed_data?.url || "Neznáme URL"}
                </a>
              </td>
              <td className="px-6 py-4">
                <pre className="text-xs bg-surface text-muted p-3 rounded-lg overflow-x-auto max-w-sm max-h-32 whitespace-pre-wrap border border-line">
                  {log.parsed_data?.text_preview || log.message}
                </pre>
              </td>
              <td className="px-6 py-4 text-right">
              {resolvingPdfId === log.id ? (
                <div className="flex flex-col gap-2 min-w-[200px]">
                  <input 
                    type="text" 
                    placeholder="IČO firmy" 
                    className="w-full text-sm border rounded px-2 py-1"
                    value={pdfData.ico}
                    onChange={(e) => setPdfData({...pdfData, ico: e.target.value})}
                  />
                  <input 
                    type="text" 
                    placeholder="Názov firmy" 
                    className="w-full text-sm border rounded px-2 py-1"
                    value={pdfData.name}
                    onChange={(e) => setPdfData({...pdfData, name: e.target.value})}
                  />
                  <input 
                    type="number" 
                    placeholder="Suma (€)" 
                    className="w-full text-sm border rounded px-2 py-1"
                    value={pdfData.amount}
                    onChange={(e) => setPdfData({...pdfData, amount: e.target.value})}
                  />
                  <div className="flex gap-2 justify-end mt-1">
                    <button 
                      onClick={() => setResolvingPdfId(null)}
                      className="text-xs text-muted hover:text-body"
                    >
                      Zrušiť
                    </button>
                    <button 
                      onClick={() => handleResolvePdf(log)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 rounded text-xs font-medium"
                    >
                      Uložiť faktúru
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setResolvingPdfId(log.id);
                    setPdfData({ 
                      ico: log.parsed_data?.extracted_ico || "", 
                      name: "", 
                      amount: log.parsed_data?.extracted_amount || "" 
                    });
                  }}
                  className="bg-amber-100 hover:bg-amber-200 text-amber-800 px-3 py-1.5 rounded-lg font-medium transition-colors text-xs"
                >
                  Skontrolovať manuálne
                </button>
              )}
            </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

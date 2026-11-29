"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle, Search } from "lucide-react";
import type { AuthHeaders, UnmappedEntity } from "../_lib/types";

type Mapping = { ico: string; name: string };

/** Spájanie neoverených entít (NO_ICO_*) so skutočnou firmou podľa IČO. */
export default function MergeTab({
  unmapped,
  authHeaders,
  onMerged,
}: {
  unmapped: UnmappedEntity[];
  authHeaders: AuthHeaders;
  onMerged: (sourceId: string) => void;
}) {
  const [edits, setEdits] = useState<Record<string, Mapping>>({});
  const [mergingId, setMergingId] = useState<string | null>(null);

  // Predvyplnené pôvodným názvom, kým admin pole neupraví.
  const mappings: Record<string, Mapping> = Object.fromEntries(
    unmapped.map((u) => [u.id, edits[u.id] ?? { ico: "", name: u.name }]),
  );
  const setMappings = setEdits;

  const handleMerge = async (sourceId: string) => {
    const target = mappings[sourceId];
    if (!target || !target.ico || !target.name) return;

    setMergingId(sourceId);
    try {
      const res = await fetch('/api/admin/merge', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ sourceEntityId: sourceId, targetIco: target.ico, targetName: target.name })
      });
      const json = await res.json();
      if (json.success) {
        onMerged(sourceId);
        setEdits(prev => {
          const next = { ...prev };
          delete next[sourceId];
          return next;
        });
      } else {
        alert("Chyba pri spájaní: " + json.error);
      }
    } catch (e) {
      console.error("Merge error:", e);
      alert("Chyba pri spájaní entít.");
    } finally {
      setMergingId(null);
    }
  };

  return (
    unmapped.length === 0 ? (
      <div className="bg-card p-12 rounded-2xl shadow-sm border border-line text-center">
        <CheckCircle className="w-16 h-16 text-emerald-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-body">Všetko je spárované!</h2>
        <p className="text-muted mt-2">Aktuálne neexistujú žiadne nesprárované entity v systéme.</p>
      </div>
    ) : (
      <div className="bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface border-b border-line text-muted uppercase text-xs">
            <tr>
              <th className="px-6 py-4">Neoverená Entita (z webu)</th>
              <th className="px-6 py-4"></th>
              <th className="px-6 py-4">Priradiť k reálnej firme</th>
              <th className="px-6 py-4 text-right">Akcia</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {unmapped.map(entity => (
              <tr key={entity.id} className="hover:bg-surface transition-colors">
                <td className="px-6 py-4">
                  <p className="font-semibold text-body">{entity.name}</p>
                  <p className="text-xs text-amber-600 font-mono mt-1">{entity.ico}</p>
                  <a 
                    href={`https://finstat.sk/hladaj?Query=${encodeURIComponent(entity.name)}`} 
                    target="_blank" 
                    rel="noreferrer" 
                    className="text-xs text-blue-600 hover:underline mt-2 flex items-center gap-1"
                  >
                    <Search className="w-3 h-3" /> Hľadať na FinStat
                  </a>
                </td>
                <td className="px-2 py-4 text-center">
                  <ArrowRight className="w-5 h-5 text-body mx-auto" />
                </td>
                <td className="px-6 py-4 flex flex-col gap-2">
                  <input
                    type="text"
                    placeholder="Zadajte skutočné IČO..."
                    className="w-full bg-card border border-line text-body px-3 py-2 rounded focus:outline-none focus:border-blue-500"
                    value={mappings[entity.id]?.ico || ""}
                    onChange={(e) => setMappings({
                      ...mappings,
                      [entity.id]: { ...mappings[entity.id], ico: e.target.value }
                    })}
                  />
                  <input
                    type="text"
                    placeholder="Zadajte skutočný názov..."
                    className="w-full bg-card border border-line text-body px-3 py-2 rounded focus:outline-none focus:border-blue-500"
                    value={mappings[entity.id]?.name || ""}
                    onChange={(e) => setMappings({
                      ...mappings,
                      [entity.id]: { ...mappings[entity.id], name: e.target.value }
                    })}
                  />
                </td>
                <td className="px-6 py-4 text-right">
                  <button
                    onClick={() => handleMerge(entity.id)}
                    disabled={!mappings[entity.id]?.ico || !mappings[entity.id]?.name || mergingId === entity.id}
                    className="bg-blue-600 hover:bg-blue-700 disabled:bg-elevated disabled:cursor-not-allowed text-white px-4 py-2 rounded-lg font-medium transition-colors text-sm"
                  >
                    {mergingId === entity.id ? "Spájam..." : "Potvrdiť zlúčenie"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  );
}

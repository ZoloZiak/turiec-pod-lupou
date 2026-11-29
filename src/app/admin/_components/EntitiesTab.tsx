import { ArrowRight } from "lucide-react";
import type { EntityRow } from "../_lib/types";

/** Zoznam všetkých firiem a organizácií v DB s odkazom na FinStat. */
export default function EntitiesTab({ allEntities }: { allEntities: EntityRow[] }) {
  return (
    <div className="bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
      <div className="p-4 bg-indigo-50 border-b border-indigo-100 flex justify-between items-center">
        <h2 className="font-bold text-indigo-900">Všetky firmy a organizácie v databáze</h2>
        <span className="text-xs font-medium text-indigo-700 bg-indigo-200 px-2 py-1 rounded-full">{allEntities.length} záznamov</span>
      </div>
      <div className="max-h-[600px] overflow-y-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface border-b border-line text-muted uppercase text-xs sticky top-0">
            <tr>
              <th className="px-6 py-4">Názov Subjektu</th>
              <th className="px-6 py-4">IČO</th>
              <th className="px-6 py-4 text-right">FinStat Odkaz</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {allEntities.map(entity => (
              <tr key={entity.id} className="hover:bg-surface">
                <td className="px-6 py-4 font-medium text-body">{entity.name}</td>
                <td className="px-6 py-4 font-mono text-muted">{entity.ico}</td>
                <td className="px-6 py-4 text-right">
                  {entity.ico && !entity.ico.startsWith('NO_ICO_') ? (
                    <a href={`https://finstat.sk/${entity.ico}`} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline inline-flex items-center gap-1 text-xs font-semibold">
                      Otvoriť <ArrowRight className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="text-xs text-muted">Nedostupné</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

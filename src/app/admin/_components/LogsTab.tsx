import type { LogEntry } from "../_lib/types";

/** Audítorské logy zberných skriptov (tabuľka system_logs). */
export default function LogsTab({ logs }: { logs: LogEntry[] }) {
  return (
    <div className="bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
      <table className="w-full text-sm text-left">
        <thead className="bg-surface border-b border-line text-muted uppercase text-xs">
          <tr>
            <th className="px-6 py-4">Dátum a Čas</th>
            <th className="px-6 py-4">Zdroj (Scraper)</th>
            <th className="px-6 py-4">Hlásenie</th>
            <th className="px-6 py-4">Detail (JSON)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {logs.length === 0 ? (
            <tr>
              <td colSpan={4} className="px-6 py-8 text-center text-muted">Zatiaľ žiadne logy (tabuľka system_logs je prázdna).</td>
            </tr>
          ) : logs.map(log => (
            <tr key={log.id} className="hover:bg-surface">
              <td className="px-6 py-4 whitespace-nowrap text-muted text-xs">
                {new Date(log.created_at).toLocaleString('sk-SK')}
              </td>
              <td className="px-6 py-4">
                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-elevated text-body">
                  {log.source}
                </span>
              </td>
              <td className="px-6 py-4 font-medium text-body">
                {log.message}
              </td>
              <td className="px-6 py-4">
                <pre className="text-xs bg-elevated text-body p-2 rounded overflow-x-auto max-w-xs">
                  {JSON.stringify(log.parsed_data, null, 2)}
                </pre>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

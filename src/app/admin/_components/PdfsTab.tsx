import { FileText } from "lucide-react";
import type { WebPdf } from "../_lib/types";

/** PDF faktúry vyťažené z webov mestských podnikov. */
export default function PdfsTab({ webPdfs }: { webPdfs: WebPdf[] }) {
  return (
    <div className="bg-card rounded-2xl shadow-sm border border-line overflow-hidden">
      <div className="p-4 bg-emerald-50 border-b border-emerald-100 flex justify-between items-center">
        <h2 className="font-bold text-emerald-900">PDF faktúry úspešne vyťažené z webu (OCR)</h2>
        <span className="text-xs font-medium text-emerald-700 bg-emerald-200 px-2 py-1 rounded-full">{webPdfs.length} dokladov</span>
      </div>
      <div className="max-h-[600px] overflow-y-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface border-b border-line text-muted uppercase text-xs sticky top-0">
            <tr>
              <th className="px-6 py-4">Dátum</th>
              <th className="px-6 py-4">Dodávateľ (Vyťažený)</th>
              <th className="px-6 py-4">Suma</th>
              <th className="px-6 py-4">Popis / Zmluva</th>
              <th className="px-6 py-4 text-right">Zdroj (PDF)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {webPdfs.map(pdf => (
              <tr key={pdf.id} className="hover:bg-surface">
                <td className="px-6 py-4 whitespace-nowrap text-muted">{new Date(pdf.transaction_date).toLocaleDateString('sk-SK')}</td>
                <td className="px-6 py-4">
                  <p className="font-medium text-body">{pdf.supplier?.name}</p>
                  <p className="text-xs text-muted font-mono">{pdf.supplier?.ico}</p>
                </td>
                <td className="px-6 py-4 font-bold text-emerald-600 whitespace-nowrap">
                  {pdf.amount_eur.toLocaleString('sk-SK', { style: 'currency', currency: 'EUR' })}
                </td>
                <td className="px-6 py-4 text-muted text-xs">
                  {pdf.description || '-'}
                </td>
                <td className="px-6 py-4 text-right">
                  <a href={pdf.source_url} target="_blank" rel="noreferrer" className="text-emerald-600 hover:underline inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap">
                    <FileText className="w-3 h-3" /> Zobraziť PDF
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

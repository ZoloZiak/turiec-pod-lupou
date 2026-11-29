import invoiceStats from '@/data/invoice-stats.json';
import type { DataStats, TopSupplier, Transaction } from './types';

/**
 * Súčty pre hlavný prehľad.
 *
 * Žiadne dvojité počítanie: hlavné peňažné súčty (výdavky, top dodávatelia) idú LEN zo
 * zmlúv v CRZ. Faktúry sú platby často v rámci existujúcej zmluvy, sčítať zmluvy aj faktúry
 * by objem nafúklo. Faktúry sú samostatná vrstva (zoznam, kontrola chýbajúcej zmluvy).
 *
 * Bez filtra IČO berie súčet a počet faktúr z predpočtu (`src/data/invoice-stats.json`),
 * lebo API načítava len faktúry nad prahom červenej vlajky, nie všetkých ~158 000.
 */
export function computeStats(
  transactions: Transaction[],
  opts: { filterIco: string | null; entitiesCount: number },
): { stats: DataStats; topSuppliers: TopSupplier[] } {
  const sum = (rows: Transaction[]) => rows.reduce((acc, t) => acc + t.effective_amount_eur, 0);

  const expenses = transactions.filter((t) => !t.is_income);
  const income = transactions.filter((t) => t.is_income);
  const contracts = expenses.filter((t) => t.source_type === 'CRZ_CONTRACT');
  const invoices = expenses.filter((t) => t.source_type === 'WEB_INVOICE');

  return {
    stats: {
      totalSpent: sum(contracts),
      totalIncome: sum(income),
      totalInvoiced: opts.filterIco ? sum(invoices) : invoiceStats.totalInvoiced || 0,
      totalContracts: contracts.length,
      invoiceCount: opts.filterIco ? invoices.length : invoiceStats.invoiceCount || 0,
      incomeCount: income.length,
      entitiesCount: opts.entitiesCount,
    },
    topSuppliers: topSuppliersByVolume(contracts, 10),
  };
}

/** Dodávatelia zoradení podľa objemu (efektívnej sumy), zoskupení podľa názvu. */
export function topSuppliersByVolume(rows: Transaction[], limit: number): TopSupplier[] {
  const byName = new Map<string, number>();
  for (const t of rows) {
    if (!t.supplier) continue;
    byName.set(t.supplier.name, (byName.get(t.supplier.name) || 0) + t.effective_amount_eur);
  }
  return [...byName]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

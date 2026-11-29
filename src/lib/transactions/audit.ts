import rpvsData from '@/data/rpvs-status.json';
import supplierContracts from '@/data/supplier-contracts.json';
import { INCOME_TX_IDS } from '@/lib/income-ids';
import { toAmount } from './amount';
import type { Transaction, TransactionRow } from './types';

/**
 * Pravidlá auditu transakcií (červené vlajky). Čisté funkcie bez prístupu k DB,
 * aby sa dali testovať a aby API routa len skladala dáta.
 */

/**
 * Prah červenej vlajky „faktúra bez zmluvy“. Je kalibrovaný na reálnych dátach: nižšie
 * hodnoty vytvárali šum z bežných priebežných nákupov (servis áut, drobné dodávky), ktoré
 * zmluvu zo zákona mať nemusia. Jedna platba nad 10 000 € bez zverejnenej zmluvy je
 * konkrétny otáznik.
 */
export const RED_FLAG_INVOICE_MIN_EUR = 10_000;

/**
 * Interné a verejné subjekty, ktoré nie sú „dodávateľ bez zmluvy“ v pravom zmysle:
 * samotné mesto (vnútorný transfer), mestské podniky a monopolní správcovia sietí.
 * Ich faktúra bez CRZ zmluvy nie je červená vlajka (rámcové alebo zákonné vzťahy).
 */
export const INTERNAL_SUPPLIER =
  /mesto martin|dopravný podnik|brantner|stefe|turvod|vodárensk|slovak telekom|slovenská pošta|slovenský plynárensk|stredoslovenská|východoslovenská|západoslovenská|orange slovensk|o2 slovakia/i;

/**
 * Predpočítaný stav dodávateľov v Registri partnerov verejného sektora
 * (`scripts/pipelines/build_rpvs_status.js`). Živý register pri záťaži padá na timeoutoch.
 */
const RPVS_STATUS: Record<string, string> =
  (rpvsData as { status: Record<string, string> }).status || {};

/**
 * IČO, ktoré majú aspoň jednu zmluvu na CORA portáli mesta (egov.martin.sk, ~30k zmlúv od 2010),
 * predpočítané v `src/etl/build-supplier-contracts.ts`. Národný CRZ máme v DB len približne od
 * 2021, faktúry od 2010: bez zmlúv mesta by audit falošne obviňoval tisíce starších faktúr,
 * kde zmluvu len nemáme, nie že neexistuje.
 */
const CITY_CONTRACT_ICOS = new Set<string>(
  (supplierContracts as { icoWithContract: string[] }).icoWithContract || [],
);

export function rpvsStatusFor(ico: string | null | undefined): string | null {
  return ico ? RPVS_STATUS[ico] || null : null;
}

/** Príjem mesta? Ručné rozhodnutie admina v DB (`direction`) má prednosť pred statickým zoznamom. */
export function isIncome(t: Pick<TransactionRow, 'id' | 'direction'>, useDirectionColumn: boolean): boolean {
  return useDirectionColumn && t.direction ? t.direction === 'INCOME' : INCOME_TX_IDS.has(t.id);
}

export interface InvoiceAuditContext {
  /** IČO dodávateľov s aspoň jednou zmluvou v národnom CRZ (živo z DB). */
  crzSupplierIcos: Set<string>;
  /** IČO dodávateľov so zmluvou na portáli mesta. Predvolene predpočítaný zoznam. */
  cityContractIcos?: Set<string>;
}

/**
 * Červená vlajka: jednotlivá faktúra ≥ 10 000 € od dodávateľa, ktorý nemá žiadnu zmluvu
 * ani v CRZ, ani na portáli mesta. Príjmy (dotácie od štátu) a interné subjekty sa
 * nikdy neoznačujú.
 */
export function isSuspiciousInvoice(
  t: Pick<TransactionRow, 'source_type' | 'supplier' | 'amount_eur'>,
  income: boolean,
  ctx: InvoiceAuditContext,
): boolean {
  if (income || t.source_type !== 'WEB_INVOICE' || !t.supplier) return false;
  const cityContracts = ctx.cityContractIcos ?? CITY_CONTRACT_ICOS;
  return (
    toAmount(t.amount_eur) >= RED_FLAG_INVOICE_MIN_EUR &&
    !ctx.crzSupplierIcos.has(t.supplier.ico) &&
    !cityContracts.has(t.supplier.ico) &&
    !INTERNAL_SUPPLIER.test(t.supplier.name)
  );
}

/** IČO všetkých dodávateľov, ktorí majú v sade aspoň jednu CRZ zmluvu. */
export function crzSupplierIcos(rows: TransactionRow[]): Set<string> {
  return new Set(
    rows.filter((t) => t.source_type === 'CRZ_CONTRACT' && t.supplier).map((t) => t.supplier!.ico),
  );
}

/** Doplní ku každej transakcii výsledok auditu a efektívnu sumu. */
export function enrichTransactions(
  rows: TransactionRow[],
  opts: { supersededIds: Set<string>; useDirectionColumn: boolean; audit: InvoiceAuditContext },
): Transaction[] {
  return rows.map((t) => {
    const is_income = isIncome(t, opts.useDirectionColumn);
    const superseded = opts.supersededIds.has(t.id);
    return {
      ...t,
      suspicious: isSuspiciousInvoice(t, is_income, opts.audit),
      is_income,
      superseded,
      effective_amount_eur: superseded ? 0 : toAmount(t.amount_eur),
      rpvs_status: rpvsStatusFor(t.supplier?.ico),
    };
  });
}

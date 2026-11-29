import { isDuplicatePublication } from '@/lib/duplicate-ids';
import { computeAmendmentSupersessions } from '@/lib/contract-amendments';

export { toAmount, effectiveAmount } from './amount';

interface CanonicalInput {
  id: string;
  external_id: string | null;
  subject: string | null;
  amount_eur: number | string | null;
}

/**
 * Pripraví transakcie na sčítavanie, aby sa tá istá zmluva nerátala viackrát:
 *
 * 1. vyhodí opakované zverejnenia tej istej CRZ zmluvy (NFP zverejňujú obe strany,
 *    re-scrape), viď `duplicate-ids.ts`;
 * 2. označí kumulatívne dodatky: CRZ dáva do každého dodatku NOVÚ CELKOVÚ cenu diela,
 *    staršie prepisy sú `superseded` a do súčtov idú nulou, viď `contract-amendments.ts`.
 */
export function canonicalize<T extends CanonicalInput>(
  rows: T[],
  supplierIcoOf: (row: T) => string | null | undefined,
): { rows: T[]; supersededIds: Set<string> } {
  const unique = rows.filter((t) => !isDuplicatePublication(t.external_id));
  const { supersededIds } = computeAmendmentSupersessions(
    unique.map((t) => {
      const ico = supplierIcoOf(t);
      return {
        id: t.id,
        subject: t.subject,
        amount_eur: t.amount_eur,
        supplier: ico != null ? { ico } : null,
      };
    }),
  );
  return { rows: unique, supersededIds };
}

import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllPages } from '@/lib/supabase';
import { correctIco } from '@/lib/entity-ico-fixes';
import type { EntityRef, SourceType, TransactionRow } from './types';

/**
 * Prístup k tabuľkám `entities` a `transactions`. Všetky dopyty, ktoré potrebuje
 * hlavný prehľad, sú tu, aby API routy len skladali výsledok.
 */

/** Chyba Supabase spôsobená chýbajúcim stĺpcom `direction` (migrácia ešte nebežala)? */
export function isMissingDirectionColumn(error: { message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return msg.includes('column') && msg.includes('direction');
}

/** Zistí, či v DB už existuje stĺpec `transactions.direction` (ručné rozhodnutia admina). */
export async function probeDirectionColumn(
  supabase: SupabaseClient,
): Promise<{ exists: boolean; error: { message?: string } | null }> {
  const { error } = await supabase.from('transactions').select('direction').limit(1);
  return { exists: !isMissingDirectionColumn(error), error };
}

/** Mestský úrad a mestské organizácie (bez zástupnej entity 99999999). */
export async function loadMunicipalEntities(supabase: SupabaseClient): Promise<EntityRef[]> {
  const { data, error } = await supabase
    .from('entities')
    .select('*')
    .eq('type', 'MUNICIPALITY')
    .neq('ico', '99999999');
  if (error) throw error;
  return data || [];
}

/**
 * Faktúr je približne 158 000 (celá história CORA od 2010). Klientovi ich neposielame všetky,
 * bežné faktúry sú v predpočítaných agregátoch. Do zoznamu idú len kandidáti na červenú vlajku.
 */
export const INVOICE_LIST_THRESHOLD = 10_000;

const BASE_COLUMNS =
  'id, external_id, source_type, amount_eur, subject, date_published, source_url';
const PARTY_COLUMNS =
  'buyer:buyer_entity_id(name, ico), supplier:supplier_entity_id(name, ico)';

/**
 * Načíta transakcie pre hlavný prehľad:
 * - všetky CRZ zmluvy (agregácie, RPVS, dodatky),
 * - faktúry nad `INVOICE_LIST_THRESHOLD`,
 * - pri `filterIco` (profil jednej organizácie) všetky jej zmluvy aj faktúry.
 *
 * IČO strán sa hneď opraví cez `correctIco` (známe chybné IČO v zdrojoch).
 */
export async function loadTransactions(
  supabase: SupabaseClient,
  opts: { filterIco: string | null; withDirection: boolean },
): Promise<TransactionRow[]> {
  const columns = opts.withDirection
    ? `${BASE_COLUMNS}, direction, ${PARTY_COLUMNS}`
    : `${BASE_COLUMNS}, ${PARTY_COLUMNS}`;

  let entityId: string | null = null;
  if (opts.filterIco) {
    const { data } = await supabase.from('entities').select('id').eq('ico', opts.filterIco).maybeSingle();
    entityId = (data?.id as string) || null;
  }

  const load = (sourceType: SourceType, filter: { minAmount?: number; entityId?: string | null }) =>
    fetchAllPages<TransactionRow>((from, to) => {
      let q = supabase.from('transactions').select(columns).eq('source_type', sourceType);
      if (filter.minAmount != null) q = q.gte('amount_eur', filter.minAmount);
      if (filter.entityId) {
        q = q.or(`supplier_entity_id.eq.${filter.entityId},buyer_entity_id.eq.${filter.entityId}`);
      }
      return q
        .order('date_published', { ascending: false })
        .range(from, to) as unknown as PromiseLike<{ data: TransactionRow[] | null; error: unknown }>;
    });

  const contracts = await load('CRZ_CONTRACT', { entityId });
  const invoices = entityId
    ? await load('WEB_INVOICE', { entityId })
    : await load('WEB_INVOICE', { minAmount: INVOICE_LIST_THRESHOLD });

  return [...contracts, ...invoices].map(withCorrectedIcos);
}

function withCorrectedIcos(row: TransactionRow): TransactionRow {
  if (row.buyer) row.buyer = { ...row.buyer, ico: correctIco(row.buyer.ico) as string };
  if (row.supplier) row.supplier = { ...row.supplier, ico: correctIco(row.supplier.ico) as string };
  return row;
}

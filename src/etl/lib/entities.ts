import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllPages } from '../../lib/supabase';
import { normNameLegal } from './parse';

/**
 * Mapa „normalizovaný názov bez právnej formy“ → id alebo IČO entity, pre entity s IČO.
 * Slúži na spárovanie dodávateľa z exportu, ktorý IČO neuvádza, s existujúcou firmou.
 */
export async function loadEntitiesByLegalName(
  supabase: SupabaseClient,
  value: 'id' | 'ico',
): Promise<Map<string, string>> {
  const rows = await fetchAllPages<{ id: string; ico: string | null; name: string | null }>((from, to) =>
    supabase.from('entities').select('id,ico,name').not('ico', 'is', null).range(from, to),
  );
  const map = new Map<string, string>();
  for (const e of rows) {
    if (e.name && e.ico) map.set(normNameLegal(e.name), value === 'id' ? e.id : e.ico);
  }
  return map;
}

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Jediné miesto, kde sa vytvára Supabase klient.
 *
 * - `getServiceClient()`  service-role kľúč (API routy, admin, ETL). Len na serveri.
 * - `getReadClient()`     service-role, ak je k dispozícii, inak anon kľúč (verejné stránky).
 *
 * Kľúče sa čítajú z prostredia (`.env.local` lokálne, secrets na Verceli / v GitHub Actions).
 */
function requireEnv(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Chýba premenná prostredia ${name}`);
  return value;
}

export function getServiceClient(): SupabaseClient {
  return createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL),
    requireEnv('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY),
  );
}

export function getReadClient(): SupabaseClient {
  return createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL),
    requireEnv(
      'SUPABASE_SERVICE_ROLE_KEY alebo NEXT_PUBLIC_SUPABASE_ANON_KEY',
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
  );
}

/** Supabase `.select()` ticho vráti najviac 1000 riadkov, preto väčšie tabuľky čítame po stránkach. */
export const PAGE_SIZE = 1000;

type PageResult<T> = { data: T[] | null; error: unknown };

/**
 * Načíta všetky riadky dopytu stránkovaním cez `.range(from, to)`.
 * `query(from, to)` musí vrátiť Supabase dopyt s rovnakým triedením pri každom volaní.
 */
export async function fetchAllPages<T>(
  query: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query(from, from + pageSize - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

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

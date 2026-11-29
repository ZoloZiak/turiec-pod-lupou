/**
 * Spoločný štart pre všetky ETL skripty v `src/etl/` (spúšťajú sa cez `tsx`, nie cez Next).
 *
 * Importuj ako PRVÝ import v skripte: načíta `.env.local`, vypne overovanie TLS
 * (štátne weby majú neúplné certifikačné reťazce) a pripraví service-role klienta.
 */
import * as dotenv from 'dotenv';
import { resolve } from 'path';
import { getServiceClient } from '../lib/supabase';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
dotenv.config({ path: resolve(process.cwd(), '.env.local') });

if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('❌ Chýba NEXT_PUBLIC_SUPABASE_URL alebo SUPABASE_SERVICE_ROLE_KEY v .env.local');
  process.exit(1);
}

export const supabase = getServiceClient();

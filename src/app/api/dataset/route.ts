import { fetchAllPages, getServiceClient } from '@/lib/supabase';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// Whitelist verejných read-only datasetov + ich default zoradenie.
// Prehliadač nikdy nehovorí s DB priamo — kľúč (service-role) ostáva na serveri.
const DATASETS: Record<string, { orderBy: string; ascending: boolean }> = {
  city_companies: { orderBy: 'name', ascending: true },
  nku_reports: { orderBy: 'year', ascending: false },
  eu_funds: { orderBy: 'year', ascending: false },
  asset_declarations: { orderBy: 'year', ascending: false },
  city_council_votes: { orderBy: 'vote_date', ascending: false },
};

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const table = searchParams.get('table') || '';
    const cfg = DATASETS[table];
    if (!cfg) {
      return NextResponse.json({ success: false, error: `Neznámy dataset: ${table}` }, { status: 400 });
    }
    const supabase = getServiceClient();

    // PostgREST vráti najviac 1000 riadkov, preto stránkujeme (napr. 1600+ hlasovaní).
    const all = await fetchAllPages((from, to) =>
      supabase.from(table).select('*').order(cfg.orderBy, { ascending: cfg.ascending }).range(from, to),
    );

    return NextResponse.json({ success: true, rows: all });
  } catch (error: unknown) {
    console.error('Dataset API Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

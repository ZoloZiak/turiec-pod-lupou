import { NextResponse } from 'next/server';
import { getServiceClient } from '@/lib/supabase';
import { canonicalize } from '@/lib/transactions/canonical';
import { crzSupplierIcos, enrichTransactions } from '@/lib/transactions/audit';
import { computeStats } from '@/lib/transactions/stats';
import {
  loadMunicipalEntities,
  loadTransactions,
  probeDirectionColumn,
} from '@/lib/transactions/repository';
import type { DataResponse } from '@/lib/transactions/types';

export const dynamic = 'force-dynamic';

/**
 * Hlavný dátový endpoint: transakcie mesta a mestských organizácií s auditom a súčtami.
 * `?ico=` zúži výsledok na jednu organizáciu (profil). Logika je v `src/lib/transactions/`.
 */
export async function GET(request: Request) {
  try {
    const filterIco = new URL(request.url).searchParams.get('ico');
    const supabase = getServiceClient();

    const { exists: withDirection } = await probeDirectionColumn(supabase);
    const entities = await loadMunicipalEntities(supabase);
    const loaded = await loadTransactions(supabase, { filterIco, withDirection });

    // Duplicitné zverejnenia preč, kumulatívne dodatky označené. Počíta sa na celej sade
    // nezávisle od filtra, aby zoskupenie zmluvných línií bolo konzistentné.
    const { rows: transactions, supersededIds } = canonicalize(loaded, (t) => t.supplier?.ico);

    const scoped = filterIco
      ? transactions.filter((t) => t.buyer?.ico === filterIco || t.supplier?.ico === filterIco)
      : transactions;

    const enriched = enrichTransactions(scoped, {
      supersededIds,
      useDirectionColumn: withDirection,
      audit: { crzSupplierIcos: crzSupplierIcos(transactions) },
    });

    const { stats, topSuppliers } = computeStats(enriched, {
      filterIco,
      entitiesCount: entities.length,
    });

    const body: DataResponse = {
      success: true,
      stats,
      topSuppliers,
      transactions: enriched,
      entities,
    };
    return NextResponse.json(body);
  } catch (error: unknown) {
    console.error('API Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

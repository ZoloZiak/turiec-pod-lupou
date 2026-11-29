import { fetchAllPages, getServiceClient } from '@/lib/supabase';
import { NextResponse } from 'next/server';
import { correctIco, wrongIcosFor } from '@/lib/entity-ico-fixes';
import { canonicalize } from '@/lib/transactions/canonical';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawIco = searchParams.get('ico');

    if (!rawIco) {
      return NextResponse.json({ success: false, error: 'Chýba IČO' }, { status: 400 });
    }
    // Ak sa dostane žiadosť na známy chybný IČO (napr. starý odkaz / orphan, ktorý Krtko
    // znova založil pred nočným merge), presmerujeme na reálne IČO (viď entity-ico-fixes.ts).
    const ico = correctIco(rawIco) as string;
    const supabase = getServiceClient();

    // Trieda ekvivalencie entít: kanonická entita (správne IČO) + prípadné ORPHAN entity,
    // ktoré Krtko cez noc znova založí s chybným IČO (napr. Nolčovo 00216822 → 00316822,
    // WATCH #89: BTI "52  222 438" → 47619503 atď.). Transakcie priviazané na orphan by inak
    // na profile chýbali, kým DB merge whack-a-mole nedobehne.
    const wrongIcos = wrongIcosFor(ico);

    // Kanonická entita (správne IČO). maybeSingle() → 0 rows nevyhodí chybu.
    const { data: canonical, error: supplierError } = await supabase
      .from('entities')
      .select('*')
      .eq('ico', ico)
      .maybeSingle();
    if (supplierError) throw supplierError;

    const entityIds: string[] = [];
    let supplier = canonical;
    if (canonical) entityIds.push(canonical.id);

    // Ak Krtko cez noc reálne IČO ešte nezaložil ako kanonickú entitu (existuje len orphan
    // s poškodeným IČO), fallback na orphan entitu z triedy ekvivalencie — inak by profil
    // vrátil 404. IČO na zobrazenie však vždy nahradíme reálnym (opraveným) IČO.
    if (wrongIcos.length > 0) {
      const { data: orphans, error: orphanErr } = await supabase
        .from('entities')
        .select('*')
        .in('ico', wrongIcos);
      if (orphanErr) throw orphanErr;
      for (const o of orphans || []) {
        if (!entityIds.includes(o.id)) entityIds.push(o.id);
        if (!supplier) supplier = { ...o, ico };
      }
    }

    if (!supplier || entityIds.length === 0) {
      return NextResponse.json({ success: false, error: 'Dodávateľ nenájdený' }, { status: 404 });
    }

    // Všetky transakcie, kde je dodávateľom niektorá entita z triedy ekvivalencie.
    // Stránkujeme, inak by pri dodávateľovi s viac ako 1000 zmluvami bol súčet podhodnotený.
    interface TxRow {
      id: string;
      external_id: string | null;
      source_type: string | null;
      amount_eur: number | null;
      subject: string | null;
      date_published: string;
      source_url: string | null;
      buyer: unknown;
    }
    const transactions = await fetchAllPages<TxRow>((from, to) =>
      supabase
        .from('transactions')
        .select('id, external_id, source_type, amount_eur, subject, date_published, source_url, buyer:buyer_entity_id(name, ico)')
        .in('supplier_entity_id', entityIds)
        .order('date_published', { ascending: false })
        .range(from, to) as unknown as PromiseLike<{ data: TxRow[] | null; error: unknown }>,
    );

    // Duplicitné zverejnenia preč (napr. MIRRI), kumulatívne dodatky označené (napr. BM-MONT:
    // 5× dodatok k tej istej stavbe). Všetky transakcie patria jednému dodávateľovi.
    const { rows: dedupTransactions, supersededIds } = canonicalize(transactions, () => ico);

    // Calculate stats — sumy z efektívnej sumy (superseded dodatky = 0).
    // totalAmount = LEN objem zmlúv (CRZ). Faktúry (WEB_INVOICE) sčítame zvlášť do totalInvoiced,
    // aby sa nezdvojovali (faktúra je platba často v rámci zmluvy). Trend graf = objem zmlúv.
    let totalAmount = 0;
    let totalInvoiced = 0;
    const yearlyVolume: Record<string, number> = {};

    dedupTransactions.forEach(t => {
      const amount = supersededIds.has(t.id) ? 0 : (Number(t.amount_eur) || 0);
      if (t.source_type === 'WEB_INVOICE') {
        totalInvoiced += amount;
        return;
      }
      totalAmount += amount;
      const year = new Date(t.date_published).getFullYear().toString();
      yearlyVolume[year] = (yearlyVolume[year] || 0) + amount;
    });

    // Format for chart
    const chartData = Object.keys(yearlyVolume).sort().map(year => ({
      year,
      value: yearlyVolume[year]
    }));

    return NextResponse.json({
      success: true,
      supplier,
      transactions: (dedupTransactions || []).map((t) => ({
        ...t,
        superseded: supersededIds.has(t.id),
        effective_amount_eur: supersededIds.has(t.id) ? 0 : (Number(t.amount_eur) || 0),
      })),
      stats: {
        totalAmount,
        totalInvoiced,
        totalCount: dedupTransactions.length,
        chartData
      }
    });
  } catch (error: unknown) {
    console.error("API /supplier Error:", error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

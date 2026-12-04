import fetch from 'node-fetch';
import { isRpvsExempt } from './rpvs-exempt';

// Re-export čistej funkcie kvôli spätnej kompatibilite starých importov.
// Klientske komponenty ju však importujú priamo z '@/lib/rpvs-exempt', aby si
// cez tento (Node-only, node-fetch) modul neťahali fetch-blob do bundle.
export { isRpvsExempt };

export interface TransactionForAudit {
  external_id?: string;
  title?: string;
  subject?: string;
  amount: number;
  buyer_name: string;
  supplier_name: string;
  supplier_ico?: string | null;
  url?: string;
  published_at?: string;
}

interface RpvsPartner {
  PartnerId?: number;
  Ico?: string;
  TypOsoby?: string;
}

interface RpvsODataRecord {
  PlatnostDo?: string | null;
}

interface RpvsODataResponse {
  value?: RpvsODataRecord[];
}

interface TelegramApiResponse {
  ok: boolean;
  [key: string]: unknown;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const RPVS_FETCH_TIMEOUT_MS = 8000;

/**
 * fetch s hornou hranicou cakania. Ak externy RPVS portal visi, AbortSignal.timeout
 * request preruzi po RPVS_FETCH_TIMEOUT_MS -> vyhodi AbortError, ktory zachyti volajuci
 * try/catch (kazdy stage checkRpvsStatus ma vlastny catch). Bez timeoutu sa mohol cely
 * audit zablokovat na pomalom/nedostupnom rpvs.gov.sk.
 */
async function fetchWithTimeout(url: string) {
  return fetch(url, { signal: AbortSignal.timeout(RPVS_FETCH_TIMEOUT_MS) });
}

export interface RpvsCheckResult {
  ico?: string | null;
  resolvedIco?: string | null;
  partnerId?: number;
  hasIco: boolean;
  active: boolean;
  exempt?: boolean;
  source?: string;
  error?: string;
}

/**
 * Robust multi-stage RPVS status checker.
 * Stage 1: Check GetPartners API for active PartnerId & detail link.
 * Stage 2: Direct OData query by ICO.
 * Stage 3: Fallback query via RPVS GetPartners JSON API using Supplier Name.
 */
export async function checkRpvsStatus(
  ico: string | null,
  supplierName?: string
): Promise<RpvsCheckResult> {
  const cleanIco = ico && !ico.startsWith('NO_ICO_') ? ico.trim() : null;

  if (isRpvsExempt(cleanIco, supplierName)) {
    return { ico: cleanIco || undefined, resolvedIco: cleanIco || undefined, hasIco: Boolean(cleanIco), active: false, exempt: true, source: 'EXEMPTION' };
  }

  // Sledujeme, či sme vôbec dostali autoritatívnu odpoveď z registra. OData endpoint je
  // primárny zdroj pravdy: keď vráti res.ok (aj prázdny value[]), vieme spoľahlivo povedať
  // "zapísaný / nezapísaný". Keď VŠETKY dopyty zlyhajú na sieťovej chybe (timeout, výpadok
  // rpvs.gov.sk), NESMIEME tvrdiť "nie je v RPVS" — inak by sme firmu falošne obvinili
  // z porušenia zákona len kvôli výpadku registra. V takom prípade vrátime error.
  let gotAuthoritativeResponse = false;

  // Stage 1: GetPartners API search for PartnerId (Direct working RPVS detail link)
  if (cleanIco) {
    try {
      const getPartnersUrl = `https://rpvs.gov.sk/rpvs/Partner/Partner/GetPartners?text=${encodeURIComponent(cleanIco)}`;
      const getPartnersRes = await fetchWithTimeout(getPartnersUrl);
      if (getPartnersRes.ok) {
        gotAuthoritativeResponse = true;
        const list = (await getPartnersRes.json()) as RpvsPartner[];
        if (Array.isArray(list) && list.length > 0) {
          const partner = list.find((p: RpvsPartner) => p.TypOsoby === 'Partner verejného sektora' || p.PartnerId);
          if (partner && partner.PartnerId) {
            return {
              ico: cleanIco,
              resolvedIco: partner.Ico || cleanIco,
              partnerId: partner.PartnerId,
              hasIco: true,
              active: true,
              source: 'GET_PARTNERS_ICO'
            };
          }
        }
      }
    } catch (err: unknown) {
      console.warn(`[RPVS GetPartners Error] ICO ${cleanIco}:`, errorMessage(err));
    }
  }

  // Stage 2: Check by ICO via OData API
  if (cleanIco) {
    try {
      const url = `https://rpvs.gov.sk/opendatav2/PartneriVerejnehoSektora?%24filter=${encodeURIComponent(`Ico eq '${cleanIco}'`)}`;
      const res = await fetchWithTimeout(url);
      if (res.ok) {
        gotAuthoritativeResponse = true;
        const data = (await res.json()) as RpvsODataResponse;
        const isActive = data.value?.some((record: RpvsODataRecord) => {
          if (!record.PlatnostDo) return true;
          return new Date(record.PlatnostDo) > new Date();
        });
        if (isActive) {
          let resolvedPartnerId: number | undefined = undefined;
          try {
            const gpRes = await fetchWithTimeout(`https://rpvs.gov.sk/rpvs/Partner/Partner/GetPartners?text=${encodeURIComponent(cleanIco)}`);
            if (gpRes.ok) {
              const gpList = (await gpRes.json()) as RpvsPartner[];
              if (Array.isArray(gpList) && gpList.length > 0 && gpList[0].PartnerId) {
                resolvedPartnerId = gpList[0].PartnerId;
              }
            }
          } catch {}
          return { ico: cleanIco, resolvedIco: cleanIco, partnerId: resolvedPartnerId, hasIco: true, active: true, source: 'ODATA_ICO' };
        }
      }
    } catch (err: unknown) {
      console.warn(`[RPVS OData Error] ICO ${cleanIco}:`, errorMessage(err));
    }
  }

  // Stage 2: Fallback - Search by ICO via GetPartners API
  if (cleanIco) {
    try {
      const url = `https://rpvs.gov.sk/rpvs/Partner/Partner/GetPartners?text=${encodeURIComponent(cleanIco)}`;
      const res = await fetchWithTimeout(url);
      if (res.ok) {
        gotAuthoritativeResponse = true;
        const list = (await res.json()) as RpvsPartner[];
        if (Array.isArray(list) && list.length > 0) {
          const partner = list.find((p: RpvsPartner) => p.TypOsoby === 'Partner verejného sektora');
          if (partner) {
            return { ico: cleanIco, resolvedIco: partner.Ico || cleanIco, hasIco: true, active: true, source: 'GET_PARTNERS_ICO' };
          }
        }
      }
    } catch (err: unknown) {
      console.warn(`[RPVS Stage 2 Error] ICO ${cleanIco}:`, errorMessage(err));
    }
  }

  // Stage 3: Fallback - Search by Supplier Name via GetPartners API
  if (supplierName && supplierName.trim().length >= 3) {
    const searchTerms = [
      supplierName.trim(),
      supplierName.replace(/,?\s*(s\.?\s*r\.?\s*o\.?|a\.?\s*s\.?|spol\.?\s*s\.?\s*r\.?\s*o\.?|k\.?\s*s\.?)$/i, '').trim(),
      supplierName.replace(/,/g, '').trim()
    ];

    for (const term of searchTerms) {
      if (!term || term.length < 3) continue;
      try {
        const url = `https://rpvs.gov.sk/rpvs/Partner/Partner/GetPartners?text=${encodeURIComponent(term)}`;
        const res = await fetchWithTimeout(url);
        if (res.ok) {
          const list = (await res.json()) as RpvsPartner[];
          if (Array.isArray(list) && list.length > 0) {
            const partner = list.find((p: RpvsPartner) => p.TypOsoby === 'Partner verejného sektora' && p.Ico);
            if (partner) {
              const odataUrl = `https://rpvs.gov.sk/opendatav2/PartneriVerejnehoSektora?%24filter=${encodeURIComponent(`Ico eq '${partner.Ico}'`)}`;
              const odataRes = await fetchWithTimeout(odataUrl);
              if (odataRes.ok) {
                const odataData = (await odataRes.json()) as RpvsODataResponse;
                const isActive = odataData.value?.some((record: RpvsODataRecord) => {
                  if (!record.PlatnostDo) return true;
                  return new Date(record.PlatnostDo) > new Date();
                });
                if (isActive) {
                  return { ico: cleanIco, resolvedIco: partner.Ico, hasIco: true, active: true, source: `GET_PARTNERS_NAME (${term})` };
                }
              }
            }
          }
        }
      } catch (err: unknown) {
        console.warn(`[RPVS Stage 3 Error] Name ${term}:`, errorMessage(err));
      }
    }
  }

  // Sem sa dostaneme, keď sme nenašli firmu ako aktívneho partnera. Rozlíš dva prípady:
  // (a) register odpovedal, len firma tam nie je zapísaná -> active:false (pravý red flag)
  // (b) register vôbec neodpovedal (výpadok/timeout) -> error, NEtvrdíme "nie je v RPVS"
  if (!gotAuthoritativeResponse) {
    return { ico: cleanIco, resolvedIco: null, hasIco: !!cleanIco, active: false, error: 'RPVS register nedostupný', source: 'ERROR' };
  }
  return { ico: cleanIco, resolvedIco: null, hasIco: !!cleanIco, active: false, source: 'NONE' };
}

export async function sendTelegramMessage(text: string, parseMode: 'HTML' | 'Markdown' = 'HTML'): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    console.log('ℹ️ [TELEGRAM DRY-RUN] TELEGRAM_BOT_TOKEN alebo TELEGRAM_CHAT_ID chýba v .env.local.');
    console.log('--- Správa, ktorá by bola odoslaná ---');
    console.log(text);
    console.log('------------------------------------');
    return false;
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: parseMode,
        disable_web_page_preview: false,
      }),
    });

    const json = (await res.json()) as TelegramApiResponse;
    if (!json.ok) {
      console.error('❌ Telegram API error:', json);
      return false;
    }

    console.log('📱 Telegram notifikácia úspešne odoslaná na mobil!');
    return true;
  } catch (err) {
    console.error('❌ Chyba pri odosielaní Telegram notifikácie:', err);
    return false;
  }
}

export interface AuditResult {
  isSuspicious: boolean;
  reason?: string;
  rpvsStatus: RpvsCheckResult;
  telegramSent: boolean;
}

export async function auditAndNotifyTransaction(tx: TransactionForAudit): Promise<AuditResult> {
  const HIGH_AMOUNT_THRESHOLD = 100000;
  const rpvs = await checkRpvsStatus(tx.supplier_ico || null, tx.supplier_name);
  const title = tx.subject || tx.title || 'Neznámy predmet';

  let isSuspicious = false;
  let reason = '';

  if (tx.amount >= HIGH_AMOUNT_THRESHOLD) {
    if (!rpvs.active) {
      isSuspicious = true;
      if (!rpvs.hasIco && !rpvs.resolvedIco) {
        reason = `Vysoká suma (${tx.amount.toLocaleString('sk-SK')} €) a CHÝBAJÚCE IČO dodávateľa bez nálezu v RPVS`;
      } else {
        const checkedIco = rpvs.resolvedIco || tx.supplier_ico;
        reason = `Vysoká suma (${tx.amount.toLocaleString('sk-SK')} €) a BEZ aktívneho zápisu v RPVS (IČO: ${checkedIco})`;
      }
    }
  }

  let telegramSent = false;

  if (isSuspicious) {
    const formattedAmount = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' }).format(tx.amount);
    const displayIco = rpvs.resolvedIco || (tx.supplier_ico && !tx.supplier_ico.startsWith('NO_ICO_') ? tx.supplier_ico : null);
    
    const message = `🚨 <b>KRTKO AUDIT ALERT: PODOZRIVÁ ZMLUVA</b> 🚨

💶 <b>Suma:</b> ${formattedAmount}
🏢 <b>Dodávateľ:</b> ${tx.supplier_name} ${displayIco ? `(IČO: ${displayIco})` : '(IČO NEZNÁME)'}
🏛️ <b>Objednávateľ:</b> ${tx.buyer_name}
📜 <b>Predmet:</b> ${title}

⚠️ <b>Dôvod varovania:</b> ${reason}
${displayIco ? `🔍 <a href="https://rpvs.gov.sk/rpvs/Partner/Partner/Vyhladavanie?NazovPodniku=&Ico=${displayIco}">Overiť v RPVS portáli</a>` : ''}
${tx.url ? `🔗 <a href="${tx.url}">Zobraziť zmluvu v CRZ</a>` : ''}

<i>Krtko - Turiec pod Lupou \u{1F50E}</i>`;

    telegramSent = await sendTelegramMessage(message, 'HTML');
  }

  return {
    isSuspicious,
    reason,
    rpvsStatus: rpvs,
    telegramSent,
  };
}

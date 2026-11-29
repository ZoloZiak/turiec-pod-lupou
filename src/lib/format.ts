/** Formátovanie čísel a dátumov pre UI (slovenský formát). */

const EUR_WHOLE = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const EUR_CENTS = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });

/** „1 234 567 €“ bez centov. Štandard pre prehľady a tabuľky. */
export function formatEur(amount: number): string {
  return EUR_WHOLE.format(amount);
}

/** „1 234 567,89 €“ s centami. Pre detail jednej zmluvy alebo faktúry. */
export function formatEurCents(amount: number): string {
  return EUR_CENTS.format(amount);
}

/** ISO dátum „2026-03-05“ → „5.3.2026“. */
export function formatDateShort(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${parseInt(d, 10)}.${parseInt(m, 10)}.${y}`;
}

/** Dátum → „5. marca 2026“, prázdna hodnota → „—“. */
export function formatDateLong(value: string | null | undefined): string {
  return value
    ? new Date(value).toLocaleDateString('sk-SK', { day: 'numeric', month: 'long', year: 'numeric' })
    : '—';
}

/** Odkaz zo zdroja (CRZ niekedy uvádza URL bez schémy) → absolútna URL alebo null. */
export function toAbsoluteUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith('http') ? url : `https://${url}`;
}

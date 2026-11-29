// Bez závislostí, bezpečné aj pre klientské komponenty.

/** Číslo zo stĺpca `amount_eur` (Supabase vracia numeric aj ako string). */
export function toAmount(value: unknown): number {
  return Number(value) || 0;
}

/** Suma, ktorá sa ráta do súčtov: superseded dodatok = 0. */
export function effectiveAmount(t: { superseded?: boolean; amount_eur: unknown }): number {
  return t.superseded ? 0 : toAmount(t.amount_eur);
}

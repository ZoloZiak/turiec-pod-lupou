/**
 * Parsovanie hodnôt zo slovenských zdrojov (exporty CORA, HTML tabuľky podnikov).
 * Čisté funkcie bez I/O, pokryté testami v `src/etl/lib/parse.test.ts`.
 */

/**
 * Suma z CSV/JSON exportu: „1 159 102,25“ (medzera = tisíce, čiarka = desatinná).
 * Bodky sa berú ako oddeľovač tisícov. Neplatná hodnota = 0.
 */
export function parseEurExport(s: string): number {
  const c = (s || '').replace(/ /g, '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(c);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Suma z HTML bunky: odstráni &nbsp;, symbol € / EUR a medzery, čiarka = desatinná.
 * Prázdna alebo neplatná hodnota = null.
 */
export function parseAmountCell(raw: string): number | null {
  const c = (raw || '')
    .replace(/&nbsp;|&#160;/g, '')
    .replace(/ /g, '')
    .replace(/€|EUR/gi, '')
    .replace(/\s/g, '')
    .replace(',', '.')
    .trim();
  if (!c) return null;
  const n = parseFloat(c);
  return Number.isFinite(n) ? n : null;
}

/**
 * Dátum „5.3.2026“ → „2026-03-05“. `strict` vyžaduje, aby bunka obsahovala len dátum;
 * inak sa nájde prvý dátum kdekoľvek v texte. Nenájdený dátum = null.
 */
export function parseSkDate(raw: string, opts: { strict?: boolean } = {}): string | null {
  const re = opts.strict ? /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/ : /(\d{1,2})\.(\d{1,2})\.(\d{4})/;
  const m = (raw || '').trim().match(re);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/** Názov firmy na porovnávanie: malé písmená, bez bodiek a čiarok, jedna medzera. */
export function normName(s: string): string {
  return (s || '').toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
}

/** Ako `normName`, navyše bez právnej formy (s. r. o., a. s., n. o., …). */
export function normNameLegal(s: string): string {
  return normName(s).replace(/\b(s r o|spol s r o|a s|akciová spoločnosť|n o|o z|k s|v o s)\b/g, '').trim();
}

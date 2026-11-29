/** Tvary dát, ktoré vracajú `/api/admin/*` routy. */

/** Hlavičky pre admin API (Bearer heslo), voliteľne doplnené o ďalšie. */
export type AuthHeaders = (extra?: Record<string, string>) => Record<string, string>;

export interface UnmappedEntity {
  id: string;
  name: string;
  ico: string;
}

export interface EntityRow {
  id: string;
  name: string;
  ico: string | null;
}

export interface WebPdf {
  id: string;
  transaction_date: string;
  amount_eur: number;
  description?: string | null;
  source_url: string;
  supplier?: { name: string; ico: string } | null;
}

export interface LogEntry {
  id: string;
  created_at: string;
  source: string;
  message: string;
  parsed_data?: {
    url?: string;
    text_preview?: string;
    extracted_ico?: string;
    extracted_amount?: string;
    [key: string]: unknown;
  } | null;
}

export interface DirectionItem {
  id: string;
  subject: string;
  amount_eur: number | string;
  source_url: string;
  reason?: string;
  current_direction?: string | null;
  done?: boolean;
  /** Názov objednávateľa. */
  buyer: string;
  /** Názov dodávateľa. */
  supplier: string;
}

export interface PromiseItem {
  id: string;
  title: string;
  description: string;
  politician_name?: string;
  status: string;
  source_url?: string;
  related_transaction_ids?: string[];
}

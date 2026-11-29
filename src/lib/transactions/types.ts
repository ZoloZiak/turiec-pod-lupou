/**
 * Tvar transakcií, ako ich vracia `/api/data`. Zdieľané medzi serverom (API routa)
 * a klientskými stránkami (analýzy, kontrola, dodávatelia), aby sa typy nerozišli.
 */
export type SourceType = 'CRZ_CONTRACT' | 'WEB_INVOICE';

export interface EntityRef {
  name: string;
  ico: string;
}

/** Riadok z tabuľky `transactions` so zjoinovaným objednávateľom a dodávateľom. */
export interface TransactionRow {
  id: string;
  external_id: string;
  source_type: SourceType;
  amount_eur: number | string;
  subject: string;
  date_published: string;
  source_url: string;
  direction?: string | null;
  buyer: EntityRef | null;
  supplier: EntityRef | null;
}

/** Transakcia obohatená o audit (červené vlajky) a efektívnu sumu. */
export interface Transaction extends TransactionRow {
  /** Faktúra ≥ 10 000 € od dodávateľa bez akejkoľvek zverejnenej zmluvy. */
  suspicious: boolean;
  /** Príjem mesta (NFP, dotácia), nie výdavok. */
  is_income: boolean;
  /** Starší prepis ceny tej istej zmluvy (kumulatívny dodatok), do súčtov sa neráta. */
  superseded: boolean;
  /** Suma, ktorá sa ráta do súčtov (superseded = 0). */
  effective_amount_eur: number;
  /** Stav dodávateľa v RPVS: registered | not_registered | exempt | unknown. */
  rpvs_status: string | null;
}

export interface DataStats {
  totalSpent: number;
  totalIncome: number;
  totalInvoiced: number;
  totalContracts: number;
  invoiceCount: number;
  incomeCount: number;
  entitiesCount: number;
}

export interface TopSupplier {
  name: string;
  value: number;
}

export interface DataResponse {
  success: boolean;
  stats: DataStats;
  topSuppliers: TopSupplier[];
  transactions: Transaction[];
  entities: EntityRef[];
  error?: string;
}

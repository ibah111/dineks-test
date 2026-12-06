export interface TenderRecord {
  id: number;
  cargo: string;
  status: number;
  changedAt: string;
  phases: Array<{ phase_type: number; start_date: string; end_date: string }>;
  contractValue: number | null;
  currencyId: number | null;
  contractVolume: number | null;
  contractVolumeUnit: number | null;
  intensity: string | null;
  paymentTerms: string | null;
  tenderSubject: string | null;
  externalId: string | null;
  externalLink: string | null;
  routes: Array<{
    fromCountry: number;
    toCountry: number;
    fromRegion: number;
    toRegion: number;
    fromCity: number | null;
    toCity: number | null;
    fromName?: string;
    toName?: string;
    distance: number | null;
    trucks: number | null;
    startingBet: number | null;
    tons: number | null;
    bodyTypes: string[];
  }>;
  raw: unknown;
}

export interface MonitorConfig {
  pollSeconds: number;
  pageSize: number;
  pagesPerCycle: number;
  regions: number[];
  minTons: number | null;
  maxTons: number | null;
  bodyTypes: string[];
}

import type { TenderRecord } from './types';

const URL = 'https://ati.su/gw/tenders/public/v1/tenders/search';

export function normalize(item: any): TenderRecord | null {
  const t = item?.tender;
  if (!Number.isInteger(t?.id) || !Array.isArray(t?.trips)) return null;
  const routes = t.trips.flatMap((trip: any) =>
    (trip.routes ?? []).map((route: any) => ({
      fromCountry: route.from_country_id,
      toCountry: route.to_country_id,
      fromRegion: route.from_region_id,
      toRegion: route.to_region_id,
      fromCity: route.from_city_id,
      toCity: route.to_city_id,
      distance: route.distance ?? null,
      trucks: route.number_of_trucks ?? null,
      startingBet: route.starting_bet_for_truck ?? null,
      tons: trip.trucks?.[0]?.loading_capacity ?? null,
      bodyTypes: String(trip.trucks?.[0]?.car_types ?? '').split(',').filter(Boolean),
    })),
  );
  return {
    id: t.id,
    cargo: t.cargo_type_name ?? t.tender_subject ?? '',
    status: t.status,
    changedAt: t.change_date ?? '',
    phases: t.phases ?? [],
    contractValue: t.contract_value ?? null,
    contractVolume: t.contract_volume ?? null,
    contractVolumeUnit: t.contract_volume_unit_id ?? null,
    routes,
    raw: item,
  };
}

export class AtiSource {
  private lastRequest = 0;

  async search(skip: number, take: number): Promise<{ count: number; tenders: TenderRecord[] }> {
    const delay = Math.max(0, 60_000 - (Date.now() - this.lastRequest));
    if (delay) await Bun.sleep(delay);
    this.lastRequest = Date.now();
    const response = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Name': 'tenders-search-ssr' },
      body: JSON.stringify({ tender_statuses: ['1', '2'], order_by: 0, take, skip }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`ATI.SU HTTP ${response.status}`);
    const data = (await response.json()) as { count?: number; tenders?: unknown[] };
    if (!Number.isInteger(data.count) || !Array.isArray(data.tenders)) throw new Error('ATI.SU: unexpected search response');
    return { count: data.count!, tenders: data.tenders.map(normalize).filter((t): t is TenderRecord => t !== null) };
  }
}

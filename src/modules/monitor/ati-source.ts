import type { TenderRecord } from './types';

const SEARCH_PATH = '/gw/tenders/public/v1/tenders/search';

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
      bodyTypes: String(trip.trucks?.[0]?.car_types ?? '')
        .split(',')
        .filter(Boolean),
    })),
  );
  return {
    id: t.id,
    cargo: t.cargo_type_name ?? t.tender_subject ?? '',
    status: t.status,
    changedAt: t.change_date ?? '',
    phases: t.phases ?? [],
    contractValue: t.contract_value ?? null,
    currencyId: t.currency_id ?? null,
    contractVolume: t.contract_volume ?? null,
    contractVolumeUnit: t.contract_volume_unit_id ?? null,
    intensity: t.intensity_min
      ? `${t.intensity_min}${t.intensity_max ? `–${t.intensity_max}` : ''} ${({ 1: 'в день', 2: 'в неделю', 3: 'в месяц' } as Record<number, string>)[t.intensity_period_id] ?? ''}`
      : null,
    routes,
    raw: item,
  };
}

export class AtiSource {
  private lastRequest = 0;
  private readonly cityNames = new Map<number, string>();
  private bodyNames: Array<{ id: string; name: string }> = [];

  private async request(path: string, body?: unknown): Promise<any> {
    const delay = Math.max(0, 60_000 - (Date.now() - this.lastRequest));
    if (delay) await Bun.sleep(delay);
    this.lastRequest = Date.now();
    const response = await fetch(`https://ati.su${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Name': 'tenders-search-ssr',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`ATI.SU ${path} HTTP ${response.status}`);
    return response.json();
  }

  async search(
    skip: number,
    take: number,
  ): Promise<{ count: number; tenders: TenderRecord[] }> {
    const data = (await this.request(SEARCH_PATH, {
      tender_statuses: ['1', '2'],
      order_by: 0,
      take,
      skip,
    })) as { count?: number; tenders?: unknown[] };
    if (!Number.isInteger(data.count) || !Array.isArray(data.tenders))
      throw new Error('ATI.SU: unexpected search response');
    return {
      count: data.count!,
      tenders: data.tenders
        .map(normalize)
        .filter((t): t is TenderRecord => t !== null),
    };
  }

  async enrich(records: TenderRecord[]): Promise<void> {
    if (!records.length) return;
    const ids = [
      ...new Set(
        records.flatMap((t) => t.routes.flatMap((r) => [r.fromCity, r.toCity])),
      ),
    ].filter(
      (id): id is number =>
        typeof id === 'number' &&
        Number.isInteger(id) &&
        id > 0 &&
        !this.cityNames.has(id),
    );
    if (ids.length) {
      const data = await this.request(
        '/gw/gis-dict/public/v1/geo/cities/by-ids',
        { ids },
      );
      for (const city of data.cities ?? [])
        this.cityNames.set(city.city_id, city.name);
    }
    if (!this.bodyNames.length) {
      const dictionaries = await this.request(
        '/gw/tenders/public/v2/dictionaries',
      );
      this.bodyNames = dictionaries.car_types ?? [];
    }
    for (const t of records)
      for (const r of t.routes) {
        r.fromName =
          r.fromCity === null ? undefined : this.cityNames.get(r.fromCity);
        r.toName = r.toCity === null ? undefined : this.cityNames.get(r.toCity);
        r.bodyTypes = r.bodyTypes.flatMap((mask) =>
          this.bodyNames
            .filter((type) => {
              const value = BigInt(type.id);
              return (
                value > 0n &&
                (value & (value - 1n)) === 0n &&
                (BigInt(mask) & value) !== 0n
              );
            })
            .map((type) => type.name),
        );
      }
  }
}

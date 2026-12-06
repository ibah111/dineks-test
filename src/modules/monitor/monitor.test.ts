import { describe, expect, test } from 'bun:test';
import { MonitorStore } from './store';
import { accepts, transportKind } from './filter';
import { AtiSource, normalize } from './ati-source';
import { message } from './message';
import type { MonitorConfig, TenderRecord } from './types';

const config: MonitorConfig = {
  pageSize: 100,
  pagesPerCycle: 10,
  regions: [],
  minTons: null,
  maxTons: null,
  bodyTypes: [],
};
const tender: TenderRecord = {
  id: 1,
  cargo: 'Продукты',
  status: 1,
  changedAt: '2026-12-06',
  phases: [],
  contractValue: 100000,
  currencyId: 1,
  contractVolume: 10,
  contractVolumeUnit: 1,
  intensity: null,
  paymentTerms: null,
  tenderSubject: null,
  externalId: null,
  externalLink: null,
  raw: null,
  routes: [
    {
      fromCountry: 1,
      toCountry: 1,
      fromRegion: 1,
      toRegion: 2,
      fromCity: 1,
      toCity: 2,
      distance: 100,
      trucks: 1,
      startingBet: null,
      tons: 20,
      bodyTypes: ['тентованный'],
    },
  ],
};

describe('monitor state', () => {
  test('queues every current tender for the requested chat and tracks a resend batch', () => {
    const store = new MonitorStore(':memory:');
    store.observe([tender, { ...tender, id: 2 }], true);
    const first = store.enqueueResendAll('-82065956827356');
    expect(first.queued).toBe(2);
    expect(store.pending().map((item) => item.chat_id)).toEqual([
      '-82065956827356',
      '-82065956827356',
    ]);
    store.sent(store.pending()[0].id, 'mid.test');
    expect(store.resendStatus(first.batchId)).toMatchObject({
      total: 2,
      sent: 1,
      pending: 1,
    });
    const second = store.enqueueResendAll('-123');
    expect(second.batchId).not.toBe(first.batchId);
    expect(second.queued).toBe(2);
  });

  test('queues baseline tenders once and respects already delivered IDs', () => {
    const store = new MonitorStore(':memory:');
    store.observe([tender, { ...tender, id: 2 }], true);
    store.markInitialized();
    expect(store.enqueueBackfill([2])).toBe(1);
    expect(store.pending()).toHaveLength(1);
    expect(store.enqueueBackfill([2])).toBe(0);
    expect(store.pending()).toHaveLength(1);
  });

  test('baselines without messages, detects change once, confirms removal twice', () => {
    const store = new MonitorStore(':memory:');
    store.observe([tender], true);
    store.markInitialized();
    expect(store.pending()).toHaveLength(0);
    store.observe([tender], true);
    expect(store.pending()).toHaveLength(0);
    store.observe([{ ...tender, contractValue: 120000 }], true);
    expect(store.pending()).toHaveLength(1);
    store.observe([{ ...tender, contractValue: 120000 }], true);
    expect(store.pending()).toHaveLength(1);
    store.observe([], false);
    store.observe([], true);
    expect(store.pending()).toHaveLength(1);
    store.observe([], true);
    expect(store.pending()).toHaveLength(2);
  });

  test('requires a Russian endpoint and excludes passenger tenders', () => {
    expect(accepts(tender, config)).toBe(true);
    expect(
      accepts({ ...tender, cargo: 'Пассажирские перевозки' }, config),
    ).toBe(false);
    const mixed = {
      ...tender,
      cargo: 'продукты питания, разный',
      tenderSubject: 'Услуги по перевозке грузов, продуктов питания, людей',
    };
    expect(transportKind(mixed)).toBe('mixed');
    expect(accepts(mixed, config)).toBe(false);
    expect(
      accepts(
        {
          ...tender,
          routes: tender.routes.map((r) => ({
            ...r,
            fromCountry: 2,
            toCountry: 3,
          })),
        },
        config,
      ),
    ).toBe(false);
  });

  test('does not call a filter change a tender removal', () => {
    const store = new MonitorStore(':memory:');
    store.observe([tender], true);
    store.markInitialized();
    const stats = store.observe([], true, new Set([tender.id]));
    expect(stats.removedCount).toBe(0);
    expect(store.inventory()).toHaveLength(0);
    expect(store.pending()).toHaveLength(0);
  });

  test('reuses detail and display fields on unchanged tenders', () => {
    const store = new MonitorStore(':memory:');
    const detailed = {
      ...tender,
      paymentTerms: 'Оплата через 90 дней',
      routes: [
        { ...tender.routes[0], fromName: 'Москва', bodyTypes: ['самосвал'] },
      ],
    };
    store.observe([detailed], true);
    store.markInitialized();
    const reused = store.reuseUnchanged({
      ...tender,
      routes: [{ ...tender.routes[0], bodyTypes: ['4096'] }],
    });
    expect(reused.paymentTerms).toBe('Оплата через 90 дней');
    expect(reused.routes[0].fromName).toBe('Москва');
    expect(reused.routes[0].bodyTypes).toEqual(['самосвал']);
    expect(store.observe([reused], true).changedCount).toBe(0);
  });

  test('queues a five-minute idle notice only after a successful scan', () => {
    const store = new MonitorStore(':memory:');
    expect(store.recordSuccessfulScan(0, 125)).toBe(false);
    (store as any).db
      .query("UPDATE meta SET value=? WHERE key='last_new_or_notice_at'")
      .run(new Date(Date.now() - 6 * 60_000).toISOString());
    expect(store.recordSuccessfulScan(0, 125)).toBe(true);
    expect(store.pending()[0].text).toContain('За последние 5 минут');
    expect(store.recordSuccessfulScan(0, 125)).toBe(false);
    expect(store.recordSuccessfulScan(1, 126)).toBe(false);
  });

  test('normalizes a public ATI record and filters a foreign route', () => {
    const publicItem = {
      tender: {
        id: 64271,
        cargo_type_name: 'Охлаждённая продукция (фреш), паллеты',
        status: 2,
        trips: [
          {
            trucks: [{ loading_capacity: 3, car_types: '4' }],
            routes: [
              {
                from_country_id: 1,
                to_country_id: 1,
                from_city_id: 3611,
                to_city_id: 107,
                distance: 116,
              },
            ],
          },
        ],
      },
    };
    const parsed = normalize(publicItem);
    expect(parsed?.id).toBe(64271);
    expect(parsed && accepts(parsed, config)).toBe(true);
    expect(
      accepts(
        {
          ...tender,
          id: 58212,
          cargo: 'инвентарь',
          routes: [{ ...tender.routes[0], fromCountry: 3, toCountry: 0 }],
        },
        config,
      ),
    ).toBe(false);
  });

  test('uses the requested compact message and a word link', () => {
    const text = message(
      {
        ...tender,
        id: 64278,
        contractVolume: 0,
        contractValue: null,
        paymentTerms: 'Оплата через 90 дней',
        tenderSubject: 'Оказание услуг грузовым транспортом',
        externalId: 'tender-4689757',
        routes: [
          {
            ...tender.routes[0],
            fromCity: null,
            fromName: 'Москва',
            toName: 'Красноярск',
            tons: 15,
            bodyTypes: ['самосвал'],
          },
        ],
      },
      'new',
    );
    expect(text).toContain('⚡ **Тендер №64278**\n📦 Груз:');
    expect(text).toContain('\n\n💰 **Стоимость:**');
    expect(text).toContain('\n\n🌍 Маршрут: Москва => Красноярск');
    expect(text).toContain('**15т** самосвал');
    expect(text).toContain('🧾 Условия оплаты: Оплата через 90 дней');
    expect(text).toContain('🆔 ID на площадке: tender-4689757');
    expect(text).toContain('[Открыть тендер](https://ati.su/tenders/64278)');
    expect(text).not.toContain('0 рейсов');
  });

  test('reads public detail fields and the regional origin', async () => {
    const originalFetch = globalThis.fetch;
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
      {
        props: {
          pageProps: {
            tender: {
              id: 64278,
              tenderSubject: 'Оказание услуг грузовым транспортом',
              externalId: 'tender-4689757',
              otherPaymentTerms: 'Оплата через 90 дней',
              trips: [
                {
                  routes: [
                    { fromCityId: null, fromRegionId: 151, toCityId: 116 },
                  ],
                },
              ],
            },
          },
        },
      },
    )}</script>`;
    globalThis.fetch = (async () =>
      new Response(html)) as unknown as typeof fetch;
    try {
      const result = await new AtiSource().detail({ ...tender, id: 64278 });
      expect(result.routes[0].fromRegion).toBe(151);
      expect(result.paymentTerms).toBe('Оплата через 90 дней');
      expect(result.externalId).toBe('tender-4689757');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('does not announce fields added by a snapshot schema change', () => {
    const store = new MonitorStore(':memory:');
    store.observe([tender], true);
    store.markInitialized();
    const legacy = { ...tender } as Record<string, unknown>;
    delete legacy.paymentTerms;
    delete legacy.tenderSubject;
    delete legacy.externalId;
    delete legacy.externalLink;
    legacy.routes = tender.routes.map((route) => {
      const copy = { ...route };
      delete copy.fromName;
      delete copy.toName;
      return copy;
    });
    (store as any).db
      .query('UPDATE tenders SET snapshot=? WHERE id=?')
      .run(JSON.stringify(legacy), tender.id);
    store.observe(
      [
        {
          ...tender,
          routes: [
            { ...tender.routes[0], fromName: 'Москва', toName: 'Коломна' },
          ],
        },
      ],
      true,
    );
    expect(store.pending()).toHaveLength(0);
  });
});

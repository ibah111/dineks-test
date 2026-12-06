import { expect, test } from 'bun:test';
import { accepts, transportKind } from './filter';
import type { MonitorConfig, TenderRecord } from './types';

const config: MonitorConfig = {
  pageSize: 200,
  pagesPerCycle: 10,
  regions: [],
  minTons: null,
  maxTons: null,
  bodyTypes: [],
};

test('excludes the mixed cargo and people tender from cargo notifications', () => {
  const record = {
    id: 64206,
    cargo: 'продукты питания, разный',
    tenderSubject: 'Услуги по перевозке грузов, продуктов питания, людей',
    routes: [{ fromCountry: 1, toCountry: 1 }],
  } as TenderRecord;
  expect(transportKind(record)).toBe('mixed');
  expect(accepts(record, config)).toBe(false);
});

import type { TenderRecord } from './types';

const date = (value: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));

export function message(
  t: TenderRecord,
  kind: 'new' | 'changed' | 'removed',
  changes: string[] = [],
): string {
  const label =
    kind === 'new'
      ? 'Новый тендер'
      : kind === 'changed'
        ? 'Изменён тендер'
        : 'Тендер снят';
  const lines = [`${label} №${t.id}`, `Груз: ${t.cargo || 'не указан'}`];
  for (const r of t.routes)
    lines.push(
      `Маршрут: ${r.fromName ?? `город ${r.fromCity}`} → ${r.toName ?? `город ${r.toCity}`}; ${r.distance ?? '?'} км; ${r.tons ?? '?'} т; кузов ${r.bodyTypes.join(', ') || '?'}; машин ${r.trucks ?? '?'}`,
    );
  if (t.contractVolume !== null)
    lines.push(
      `Объём: ${t.contractVolume} ${({ 1: 'рейсов', 2: 'тонн', 3: 'м³' } as Record<number, string>)[t.contractVolumeUnit ?? 0] ?? 'единиц'}`,
    );
  if (t.intensity) lines.push(`Интенсивность: ${t.intensity}`);
  const price =
    t.currencyId === 1 &&
    t.contractValue !== null &&
    t.contractVolumeUnit === 1 &&
    t.contractVolume &&
    t.routes.length === 1
      ? `${Math.round(t.contractValue / t.contractVolume).toLocaleString('ru-RU')} ₽ за рейс`
      : '₽ за рейс не рассчитать: нет однозначной суммы и числа рейсов';
  lines.push(
    `Стоимость контракта: ${t.contractValue?.toLocaleString('ru-RU') ?? 'не указана'} ${t.currencyId === 1 ? '₽' : '(валюта не определена)'}`,
    `Начальная ставка: ${t.routes.map((r) => r.startingBet ?? 'не указана').join(', ')}`,
    `Оценка: ${price}`,
  );
  const bid = t.phases.find((p) => p.phase_type === 0 || p.phase_type === 2);
  const transport = t.phases.find((p) => p.phase_type === 1);
  if (bid) lines.push(`Приём предложений до ${date(bid.end_date)} МСК`);
  if (transport)
    lines.push(
      `Перевозки: ${date(transport.start_date)} — ${date(transport.end_date)} МСК`,
    );
  if (changes.length) lines.push(`Изменения: ${changes.join(', ')}`);
  lines.push(`[Открыть тендер](https://ati.su/tenders/${t.id})`);
  return lines.join('\n');
}

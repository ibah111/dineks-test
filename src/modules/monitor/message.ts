import type { TenderRecord } from './types';

const date = (value: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));

const tripsWord = (count: number): string => {
  const category = new Intl.PluralRules('ru-RU').select(count);
  return category === 'one' ? 'рейс' : category === 'few' ? 'рейса' : 'рейсов';
};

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
  if (kind === 'removed')
    return `${label} №${t.id}\nГруз: ${t.cargo || 'не указан'}\n[Открыть тендер](https://ati.su/tenders/${t.id})`;
  if (kind === 'changed')
    return `${label} №${t.id}\n${changes.join('\n')}\n[Открыть тендер](https://ati.su/tenders/${t.id})`;
  const lines = [`${label} №${t.id}`, `Груз: ${t.cargo || 'не указан'}`];
  for (const r of t.routes)
    lines.push(
      `Маршрут: ${r.fromName ?? (r.fromCity ? `город ${r.fromCity}` : 'не указан')} → ${r.toName ?? (r.toCity ? `город ${r.toCity}` : 'не указан')}; ${r.distance ?? '?'} км; ${r.tons ?? '?'} т; кузов ${r.bodyTypes.join(', ') || '?'}; машин ${r.trucks ?? '?'}`,
    );
  if (t.contractVolume !== null)
    lines.push(
      `Объём: ${t.contractVolume} ${t.contractVolumeUnit === 1 ? tripsWord(t.contractVolume) : (({ 2: 'тонн', 3: 'м³' } as Record<number, string>)[t.contractVolumeUnit ?? 0] ?? 'единиц')}`,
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
    `Стоимость контракта: ${t.contractValue === null ? 'не указана' : `${t.contractValue.toLocaleString('ru-RU')} ${t.currencyId === 1 ? '₽' : '(валюта не определена)'}`}`,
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

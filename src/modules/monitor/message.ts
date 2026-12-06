import type { TenderRecord } from './types';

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
  const lines = [`Тендер #${t.id}`, `Груз: ${t.cargo || 'не указан'}`];
  const routes = [
    ...new Set(
      t.routes.map(
        (r) =>
          `${r.fromName ?? (r.fromCity ? `город ${r.fromCity}` : 'не указано')} => ${r.toName ?? (r.toCity ? `город ${r.toCity}` : 'не указано')}`,
      ),
    ),
  ];
  for (const route of routes) lines.push(`Маршрут: ${route}`);
  lines.push(
    `Стоимость контракта: ${t.contractValue === null ? 'не указана' : `${t.contractValue.toLocaleString('ru-RU')} ${t.currencyId === 1 ? '₽' : '(валюта не определена)'}`}`,
  );
  if (t.paymentTerms) lines.push(`Условия оплаты: ${t.paymentTerms}`);
  const variants = [
    ...new Set(
      t.routes.map(
        (r) =>
          `${r.tons && r.tons > 0 ? `**${r.tons}т** ` : ''}${r.bodyTypes.join(', ') || 'тип не указан'}`,
      ),
    ),
  ];
  if (variants.length)
    lines.push(`Варианты транспорта: ${variants.join('; ')}`);
  if (t.tenderSubject || t.externalId) {
    lines.push('Тендерная документация: **Доп. информация**');
    if (t.tenderSubject)
      lines.push(
        `**Название тендера на площадке проведения:** ${t.tenderSubject}`,
      );
    if (t.externalId)
      lines.push(`**ID тендера на площадке проведения:** ${t.externalId}`);
  }
  lines.push(`[Открыть тендер](https://ati.su/tenders/${t.id})`);
  return lines.join('\n');
}

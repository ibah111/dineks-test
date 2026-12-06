import type { MonitorConfig, TenderRecord } from './types';

export function accepts(t: TenderRecord, config: MonitorConfig): boolean {
  const cargo = t.cargo.toLowerCase();
  if (!t.routes.length || /пассажир|перевозк[аи] людей|автобус/.test(cargo))
    return false;
  return t.routes.some((r) => {
    if (r.fromCountry !== 1 && r.toCountry !== 1) return false;
    if (
      config.regions.length &&
      !config.regions.includes(r.fromRegion) &&
      !config.regions.includes(r.toRegion)
    )
      return false;
    if (config.minTons !== null && (r.tons === null || r.tons < config.minTons))
      return false;
    if (config.maxTons !== null && (r.tons === null || r.tons > config.maxTons))
      return false;
    if (
      config.bodyTypes.length &&
      !r.bodyTypes.some((body) =>
        config.bodyTypes.some(
          (wanted) => (BigInt(body) & BigInt(wanted)) !== 0n,
        ),
      )
    )
      return false;
    return true;
  });
}

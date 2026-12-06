import { AtiSource } from '../src/modules/monitor/ati-source';
import { accepts } from '../src/modules/monitor/filter';
import { MonitorStore } from '../src/modules/monitor/store';
import type { MonitorConfig } from '../src/modules/monitor/types';
import { existsSync } from 'node:fs';

const config = (await Bun.file(
  process.env.MONITOR_CONFIG ?? 'config/monitor.json',
).json()) as MonitorConfig;
const source = new AtiSource();
const databasePath = process.env.MONITOR_DB_PATH ?? 'data/monitor.sqlite';
if (!existsSync(databasePath))
  throw new Error(`Monitor database does not exist: ${databasePath}`);
const store = new MonitorStore(databasePath);
const sourceIds = new Set<number>();
let count = Infinity;
for (let skip = 0; skip < count; skip += config.pageSize) {
  const result = await source.search(skip, config.pageSize);
  count = result.count;
  for (const tender of result.tenders.filter((item) => accepts(item, config)))
    sourceIds.add(tender.id);
}
const database = store.inventory();
const databaseIds = new Set(database.map((row) => row.id));
console.log(
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      sourceCount: sourceIds.size,
      databaseCount: databaseIds.size,
      missingInDatabase: [...sourceIds].filter((id) => !databaseIds.has(id)),
      absentFromCurrentSource: [...databaseIds].filter(
        (id) => !sourceIds.has(id),
      ),
      note: 'Current public search only; historical disappearance cannot be proven from this endpoint.',
    },
    null,
    2,
  ),
);

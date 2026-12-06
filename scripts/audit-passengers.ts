import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { transportKind } from '../src/modules/monitor/filter';
import type { TenderRecord } from '../src/modules/monitor/types';

const databasePath = process.env.MONITOR_DB_PATH ?? 'data/monitor.sqlite';
if (!existsSync(databasePath))
  throw new Error(`Monitor database does not exist: ${databasePath}`);
const db = new Database(databasePath, { readonly: true });
const rows = db
  .query('SELECT id,snapshot FROM tenders ORDER BY id')
  .all() as Array<{
  id: number;
  snapshot: string;
}>;
const counts = { passenger: 0, mixed: 0, 'no-passenger-indicator': 0 };
const review: Array<{
  id: number;
  kind: string;
  cargo: string;
  subject: string | null;
}> = [];
for (const row of rows) {
  const record = JSON.parse(row.snapshot) as TenderRecord;
  const kind = transportKind(record);
  counts[kind]++;
  if (kind !== 'no-passenger-indicator')
    review.push({
      id: row.id,
      kind,
      cargo: record.cargo,
      subject: record.tenderSubject,
    });
}
console.log(JSON.stringify({ checked: rows.length, counts, review }, null, 2));

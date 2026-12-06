import { MaxClient } from '../src/modules/monitor/max-client';
import { MonitorStore } from '../src/modules/monitor/store';
import { existsSync } from 'node:fs';

const excludedIds = process.argv
  .slice(2)
  .map(Number)
  .filter((id) => Number.isInteger(id) && id > 0);
const databasePath = process.env.MONITOR_DB_PATH ?? 'data/monitor.sqlite';
if (!existsSync(databasePath))
  throw new Error(`Monitor database does not exist: ${databasePath}`);
const store = new MonitorStore(databasePath);
const queued = store.enqueueBackfill(excludedIds);
console.log(`Queued ${queued} baseline tenders`);

const max = new MaxClient();
let sent = 0;
let failed = 0;
for (;;) {
  const pending = store.pending();
  if (!pending.length) break;
  for (const item of pending) {
    try {
      const mid = await max.send(item.text);
      store.sent(item.id, mid);
      sent++;
      console.log(`Sent ${sent}: outbox ${item.id}, MAX ${mid}`);
      await Bun.sleep(1000);
    } catch (error) {
      store.failed(item.id, item.attempts + 1);
      failed++;
      console.error(`Outbox ${item.id} failed: ${String(error)}`);
    }
  }
}
console.log(JSON.stringify({ queued, sent, failed, summary: store.summary() }));

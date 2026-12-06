import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TenderRecord } from './types';
import { message } from './message';

function describeChange(key: string, value: any): string {
  if (key === 'routes')
    return (value as TenderRecord['routes'])
      .map(
        (route) =>
          `${route.fromName ?? route.fromCity ?? '?'}→${route.toName ?? route.toCity ?? '?'} ${route.distance ?? '?'} км, ${route.tons ?? '?'} т, ${route.bodyTypes.join('/')} ${route.trucks ?? '?'} машин`,
      )
      .join('; ');
  if (key === 'phases')
    return (value as TenderRecord['phases'])
      .map((phase) => `${phase.phase_type}: ${phase.end_date}`)
      .join('; ');
  return String(value ?? 'не указано');
}

const comparable = (key: string, value: any): string =>
  JSON.stringify(
    key === 'routes'
      ? (value as TenderRecord['routes']).map((route) => {
          const copy = { ...route };
          delete copy.fromName;
          delete copy.toName;
          return copy;
        })
      : value,
  );

export class MonitorStore {
  private readonly db: Database;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path, { create: true, strict: true });
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tenders (id INTEGER PRIMARY KEY, snapshot TEXT NOT NULL, last_seen TEXT NOT NULL, missing_scans INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, tender_id INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_attempt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, max_message_id TEXT);`);
    const columns = this.db.query('PRAGMA table_info(outbox)').all() as Array<{
      name: string;
    }>;
    if (!columns.some((column) => column.name === 'chat_id'))
      this.db.exec('ALTER TABLE outbox ADD COLUMN chat_id TEXT');
    if (!columns.some((column) => column.name === 'batch_id'))
      this.db.exec('ALTER TABLE outbox ADD COLUMN batch_id TEXT');
  }

  get initialized(): boolean {
    return !!this.db
      .query("SELECT value FROM meta WHERE key='initialized'")
      .get();
  }

  markInitialized(): void {
    this.db
      .query(
        "INSERT OR REPLACE INTO meta(key,value) VALUES ('initialized','1')",
      )
      .run();
  }

  needsDetail(record: TenderRecord): boolean {
    if (!this.initialized) return false;
    const row = this.db
      .query('SELECT snapshot FROM tenders WHERE id=?')
      .get(record.id) as { snapshot: string } | null;
    if (!row) return true;
    return (
      (JSON.parse(row.snapshot) as TenderRecord).changedAt !== record.changedAt
    );
  }

  reuseUnchanged(record: TenderRecord): TenderRecord {
    const row = this.db
      .query('SELECT snapshot FROM tenders WHERE id=?')
      .get(record.id) as { snapshot: string } | null;
    if (!row) return record;
    const old = JSON.parse(row.snapshot) as TenderRecord;
    if (old.changedAt !== record.changedAt) return record;
    return {
      ...record,
      paymentTerms: record.paymentTerms ?? old.paymentTerms,
      tenderSubject: record.tenderSubject ?? old.tenderSubject,
      externalId: record.externalId ?? old.externalId,
      routes: record.routes.map((route, index) => ({
        ...route,
        fromName: old.routes[index]?.fromName,
        toName: old.routes[index]?.toName,
        bodyTypes: old.routes[index]?.bodyTypes ?? route.bodyTypes,
      })),
    };
  }

  observe(
    records: TenderRecord[],
    fullScan: boolean,
    sourceIds?: Set<number>,
  ): { newCount: number; changedCount: number; removedCount: number } {
    const now = new Date().toISOString();
    const stats = { newCount: 0, changedCount: 0, removedCount: 0 };
    const insert = this.db.query(
      'INSERT INTO tenders(id,snapshot,last_seen,missing_scans) VALUES (?,?,?,0)',
    );
    const update = this.db.query(
      'UPDATE tenders SET snapshot=?,last_seen=?,missing_scans=0 WHERE id=?',
    );
    const queue = this.db.query(
      'INSERT INTO outbox(tender_id,kind,text) VALUES (?,?,?)',
    );
    this.db.transaction(() => {
      for (const record of records) {
        const snapshot = JSON.stringify({ ...record, raw: undefined });
        const existing = this.db
          .query('SELECT snapshot FROM tenders WHERE id=?')
          .get(record.id) as { snapshot: string } | null;
        if (!existing) {
          insert.run(record.id, snapshot, now);
          if (this.initialized) {
            queue.run(record.id, 'new', message(record, 'new'));
            stats.newCount++;
          }
        } else {
          update.run(snapshot, now, record.id);
          if (this.initialized && existing.snapshot !== snapshot) {
            const old = JSON.parse(existing.snapshot) as TenderRecord;
            const changes = [
              'cargo',
              'status',
              'phases',
              'contractValue',
              'contractVolume',
              'paymentTerms',
              'tenderSubject',
              'externalId',
              'routes',
            ]
              .filter(
                (key) =>
                  (!['paymentTerms', 'tenderSubject', 'externalId'].includes(
                    key,
                  ) ||
                    (old as any)[key] !== undefined) &&
                  comparable(key, (old as any)[key]) !==
                    comparable(key, (record as any)[key]),
              )
              .map((key) => {
                const label =
                  (
                    {
                      cargo: 'груз',
                      status: 'статус',
                      phases: 'сроки',
                      contractValue: 'стоимость',
                      contractVolume: 'объём',
                      paymentTerms: 'условия оплаты',
                      tenderSubject: 'название на площадке',
                      externalId: 'ID на площадке',
                      routes: 'маршруты и транспорт',
                    } as Record<string, string>
                  )[key] ?? key;
                return `${label}: ${describeChange(key, (old as any)[key])} → ${describeChange(key, (record as any)[key])}`;
              });
            if (changes.length) {
              queue.run(
                record.id,
                'changed',
                message(record, 'changed', changes),
              );
              stats.changedCount++;
            }
          }
        }
      }
      if (fullScan) {
        const ids = new Set(records.map((record) => record.id));
        const rows = this.db
          .query('SELECT id,snapshot,missing_scans FROM tenders')
          .all() as Array<{
          id: number;
          snapshot: string;
          missing_scans: number;
        }>;
        for (const row of rows) {
          if (ids.has(row.id)) continue;
          if (sourceIds?.has(row.id)) {
            this.db.query('DELETE FROM tenders WHERE id=?').run(row.id);
            continue;
          }
          if (row.missing_scans >= 1 && this.initialized) {
            queue.run(
              row.id,
              'removed',
              message(JSON.parse(row.snapshot), 'removed'),
            );
            this.db.query('DELETE FROM tenders WHERE id=?').run(row.id);
            stats.removedCount++;
          } else
            this.db
              .query(
                'UPDATE tenders SET missing_scans=missing_scans+1 WHERE id=?',
              )
              .run(row.id);
        }
      }
    })();
    return stats;
  }

  recordSuccessfulScan(newCount: number, foundCount: number): boolean {
    const now = new Date();
    const row = this.db
      .query("SELECT value FROM meta WHERE key='last_new_or_notice_at'")
      .get() as { value: string } | null;
    if (newCount > 0 || !row) {
      this.db
        .query(
          "INSERT OR REPLACE INTO meta(key,value) VALUES ('last_new_or_notice_at',?)",
        )
        .run(now.toISOString());
      return false;
    }
    if (now.getTime() - Date.parse(row.value) < 5 * 60_000) return false;
    this.db.transaction(() => {
      this.db
        .query('INSERT INTO outbox(tender_id,kind,text) VALUES (0,?,?)')
        .run(
          'idle',
          `За последние 5 минут новых тендеров на ATI.SU не обнаружено. Проверено подходящих тендеров: ${foundCount}.`,
        );
      this.db
        .query(
          "INSERT OR REPLACE INTO meta(key,value) VALUES ('last_new_or_notice_at',?)",
        )
        .run(now.toISOString());
    })();
    return true;
  }

  pending(): Array<{
    id: number;
    text: string;
    attempts: number;
    chat_id: string | null;
  }> {
    return this.db
      .query(
        "SELECT id,text,attempts,chat_id FROM outbox WHERE state='pending' AND next_attempt<=CURRENT_TIMESTAMP ORDER BY CASE WHEN kind='resend' THEN 1 ELSE 0 END,id LIMIT 10",
      )
      .all() as Array<{
      id: number;
      text: string;
      attempts: number;
      chat_id: string | null;
    }>;
  }

  enqueueResendAll(chatId: string): { batchId: string; queued: number } {
    const batchId = randomUUID();
    const rows = this.db
      .query('SELECT id,snapshot FROM tenders ORDER BY id')
      .all() as Array<{ id: number; snapshot: string }>;
    const insert = this.db.query(
      "INSERT INTO outbox(tender_id,kind,text,chat_id,batch_id) VALUES (?,'resend',?,?,?)",
    );
    this.db.transaction(() => {
      for (const row of rows)
        insert.run(
          row.id,
          message(JSON.parse(row.snapshot) as TenderRecord, 'new'),
          chatId,
          batchId,
        );
    })();
    return { batchId, queued: rows.length };
  }

  resendStatus(batchId: string): {
    batchId: string;
    chatId: string;
    total: number;
    sent: number;
    pending: number;
    retrying: number;
  } | null {
    const row = this.db
      .query(
        "SELECT chat_id AS chatId, COUNT(*) AS total, SUM(state='sent') AS sent, SUM(state='pending') AS pending, SUM(state='pending' AND attempts>0) AS retrying FROM outbox WHERE kind='resend' AND batch_id=?",
      )
      .get(batchId) as {
      chatId: string | null;
      total: number;
      sent: number | null;
      pending: number | null;
      retrying: number | null;
    };
    if (!row.total || !row.chatId) return null;
    return {
      batchId,
      chatId: row.chatId,
      total: row.total,
      sent: row.sent ?? 0,
      pending: row.pending ?? 0,
      retrying: row.retrying ?? 0,
    };
  }

  enqueueBackfill(excludedIds: number[] = []): number {
    const rows = this.db
      .query('SELECT id,snapshot FROM tenders ORDER BY id')
      .all() as Array<{ id: number; snapshot: string }>;
    const insert = this.db.query(
      "INSERT INTO outbox(tender_id,kind,text) SELECT ?, 'backfill', ? WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE tender_id=? AND kind IN ('new','backfill'))",
    );
    let queued = 0;
    this.db.transaction(() => {
      for (const row of rows) {
        if (excludedIds.includes(row.id)) continue;
        const record = JSON.parse(row.snapshot) as TenderRecord;
        queued += insert.run(row.id, message(record, 'new'), row.id).changes;
      }
    })();
    return queued;
  }

  sent(id: number, messageId: string): void {
    this.db
      .query("UPDATE outbox SET state='sent',max_message_id=? WHERE id=?")
      .run(messageId, id);
  }

  failed(id: number, attempts: number): void {
    const delay = Math.min(3600, 2 ** Math.min(attempts, 10));
    this.db
      .query(
        "UPDATE outbox SET attempts=?,next_attempt=datetime('now', ? || ' seconds') WHERE id=?",
      )
      .run(attempts, delay, id);
  }

  summary(): unknown {
    return {
      tenders: this.db.query('SELECT COUNT(*) AS n FROM tenders').get(),
      outbox: this.db
        .query('SELECT state,COUNT(*) AS n FROM outbox GROUP BY state')
        .all(),
    };
  }

  inventory(): Array<{ id: number; last_seen: string; missing_scans: number }> {
    return this.db
      .query('SELECT id,last_seen,missing_scans FROM tenders ORDER BY id')
      .all() as Array<{ id: number; last_seen: string; missing_scans: number }>;
  }
}

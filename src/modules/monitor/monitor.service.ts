import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AtiSource } from './ati-source';
import { accepts } from './filter';
import { MaxClient } from './max-client';
import { MonitorStore } from './store';
import type { MonitorConfig, TenderRecord } from './types';

@Injectable()
export class MonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MonitorService.name);
  private readonly source = new AtiSource();
  private readonly store = new MonitorStore(
    process.env.MONITOR_DB_PATH ?? 'data/monitor.sqlite',
  );
  private readonly max = new MaxClient();
  private running = false;
  private flushing = false;
  private stopped = false;
  private readonly config: MonitorConfig = JSON.parse(
    readFileSync(process.env.MONITOR_CONFIG ?? 'config/monitor.json', 'utf8'),
  );

  onModuleInit(): void {
    if (process.env.MONITOR_ENABLED === 'false') return;
    if (!process.env.BOT_TOKEN_MESSENGER_MAX || !process.env.MAX_CHAT_ID) {
      this.logger.warn(
        'MAX token or chat ID is missing; notifications will remain queued',
      );
    }
    this.flush().catch((error) => this.logger.error(String(error)));
  }

  onModuleDestroy(): void {
    this.stopped = true;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async run(): Promise<void> {
    if (this.stopped || process.env.MONITOR_ENABLED === 'false') return;
    if (this.running) {
      this.logger.warn(
        'Ежеминутная проверка пропущена: предыдущая ещё выполняется',
      );
      return;
    }
    this.running = true;
    try {
      await this.cycle();
    } catch (error) {
      this.logger.error(`Monitor cycle failed: ${String(error)}`);
    } finally {
      await this.flush();
      this.running = false;
    }
  }

  async cycle(): Promise<void> {
    const collected: TenderRecord[] = [];
    const sourceIds = new Set<number>();
    let count = Infinity;
    let pages = 0;
    for (
      let skip = 0;
      skip < count && pages < this.config.pagesPerCycle;
      skip += this.config.pageSize
    ) {
      const result = await this.source.search(skip, this.config.pageSize);
      count = result.count;
      for (const tender of result.tenders) sourceIds.add(tender.id);
      collected.push(...result.tenders.filter((t) => accepts(t, this.config)));
      pages++;
    }
    const fullScan = pages * this.config.pageSize >= count;
    for (let index = 0; index < collected.length; index++) {
      if (this.store.needsDetail(collected[index]))
        collected[index] = await this.source.detail(collected[index]);
      else collected[index] = this.store.reuseUnchanged(collected[index]);
    }
    await this.source.enrich(collected);
    const stats = this.store.observe(collected, fullScan, sourceIds);
    if (!this.store.initialized && fullScan) this.store.markInitialized();
    const idleNotice = fullScan
      ? this.store.recordSuccessfulScan(stats.newCount, collected.length)
      : false;
    this.logger.log(
      `Вызвана ежеминутная проверка тендеров. Найдено: ${collected.length}, новых: ${stats.newCount}; всего в источнике: ${count}; полный обход: ${fullScan}`,
    );
    if (stats.newCount === 0) this.logger.log('Новые тендеры не обнаружены');
    if (idleNotice)
      this.logger.log('В MAX поставлена сводка за 5 минут без новых тендеров');
  }

  @Cron('*/10 * * * * *')
  private async flush(): Promise<void> {
    if (
      this.flushing ||
      this.stopped ||
      process.env.MONITOR_ENABLED === 'false'
    )
      return;
    this.flushing = true;
    try {
      for (const item of this.store.pending()) {
        try {
          const mid = await this.max.send(item.text, item.chat_id ?? undefined);
          this.store.sent(item.id, mid);
          this.logger.log(`MAX notification ${item.id}: ${mid}`);
        } catch (error) {
          this.store.failed(item.id, item.attempts + 1);
          this.logger.error(
            `MAX notification ${item.id} failed: ${String(error)}`,
          );
        }
        await Bun.sleep(1000);
      }
    } finally {
      this.flushing = false;
    }
  }

  resendAll(chatId: string): { batchId: string; queued: number } {
    const result = this.store.enqueueResendAll(chatId);
    this.flush().catch((error) => this.logger.error(String(error)));
    return result;
  }

  resendStatus(batchId: string) {
    return this.store.resendStatus(batchId);
  }

  summary(): unknown {
    return this.store.summary();
  }
}

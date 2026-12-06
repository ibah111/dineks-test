import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { readFileSync } from 'node:fs';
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
  private timer?: ReturnType<typeof setTimeout>;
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
    this.run().catch((error) => this.logger.error(String(error)));
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private async run(): Promise<void> {
    try {
      await this.cycle();
    } catch (error) {
      this.logger.error(`Monitor cycle failed: ${String(error)}`);
    } finally {
      await this.flush();
      if (!this.stopped)
        this.timer = setTimeout(
          () => this.run(),
          Math.max(60, this.config.pollSeconds) * 1000,
        );
    }
  }

  async cycle(): Promise<void> {
    const collected: TenderRecord[] = [];
    let count = Infinity;
    let pages = 0;
    for (
      let skip = 0;
      skip < count && pages < this.config.pagesPerCycle;
      skip += this.config.pageSize
    ) {
      const result = await this.source.search(skip, this.config.pageSize);
      count = result.count;
      collected.push(...result.tenders.filter((t) => accepts(t, this.config)));
      pages++;
    }
    const fullScan = pages * this.config.pageSize >= count;
    for (let index = 0; index < collected.length; index++) {
      if (this.store.needsDetail(collected[index]))
        collected[index] = await this.source.detail(collected[index]);
    }
    await this.source.enrich(collected);
    this.store.observe(collected, fullScan);
    if (!this.store.initialized && fullScan) this.store.markInitialized();
    this.logger.log(
      `ATI.SU: ${collected.length} selected of ${count}; full scan: ${fullScan}`,
    );
  }

  private async flush(): Promise<void> {
    for (const item of this.store.pending()) {
      try {
        const mid = await this.max.send(item.text);
        this.store.sent(item.id, mid);
        this.logger.log(`MAX notification ${item.id}: ${mid}`);
      } catch (error) {
        this.store.failed(item.id, item.attempts + 1);
        this.logger.error(
          `MAX notification ${item.id} failed: ${String(error)}`,
        );
      }
    }
  }

  summary(): unknown {
    return this.store.summary();
  }
}

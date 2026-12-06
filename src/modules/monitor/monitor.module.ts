import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { MonitorService } from './monitor.service';

@Module({ imports: [ScheduleModule.forRoot()], providers: [MonitorService] })
export class MonitorModule {}

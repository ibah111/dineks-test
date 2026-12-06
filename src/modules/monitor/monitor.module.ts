import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { MonitorService } from './monitor.service';
import { ResendController } from './resend.controller';
import { ResendAdminGuard } from './resend-admin.guard';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [ResendController],
  providers: [MonitorService, ResendAdminGuard],
})
export class MonitorModule {}

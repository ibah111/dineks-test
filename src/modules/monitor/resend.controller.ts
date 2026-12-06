import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { MonitorService } from './monitor.service';
import { ResendAdminGuard } from './resend-admin.guard';
import { ResendAllDto } from './resend-all.dto';

@Controller('monitor/resend-all')
@UseGuards(ResendAdminGuard)
@ApiHeader({
  name: 'x-monitor-admin-token',
  description: 'Value of MONITOR_ADMIN_TOKEN from .env',
  required: true,
})
export class ResendController {
  constructor(private readonly monitor: MonitorService) {}

  @Post()
  @HttpCode(202)
  resend(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: ResendAllDto,
  ) {
    if (process.env.MONITOR_ENABLED === 'false')
      throw new ServiceUnavailableException('Monitor is disabled');
    return this.monitor.resendAll(body.chatId);
  }

  @Get(':batchId')
  status(
    @Param('batchId', new ParseUUIDPipe({ version: '4' })) batchId: string,
  ) {
    const status = this.monitor.resendStatus(batchId);
    if (!status) throw new NotFoundException('Resend batch not found');
    return status;
  }
}

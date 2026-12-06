import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

@Injectable()
export class ResendAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.MONITOR_ADMIN_TOKEN;
    if (!expected)
      throw new ServiceUnavailableException('MONITOR_ADMIN_TOKEN is not set');
    const request = context.switchToHttp().getRequest<Request>();
    const supplied = request.header('x-monitor-admin-token') ?? '';
    const actualBytes = Buffer.from(supplied);
    const expectedBytes = Buffer.from(expected);
    if (
      actualBytes.length !== expectedBytes.length ||
      !timingSafeEqual(actualBytes, expectedBytes)
    )
      throw new UnauthorizedException();
    return true;
  }
}

import { describe, beforeEach, afterEach, expect, it } from 'bun:test';
import { Test, TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '@/app.module';
import { MonitorService } from '@/modules/monitor/monitor.service';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

describe('AppController (e2e)', () => {
  process.env.MONITOR_ENABLED = 'false';
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });
});

describe('resend-all (e2e)', () => {
  const batchId = 'c0d745a1-a8cf-4fc6-8ca1-08addb73b9b0';
  let app: INestApplication;

  beforeEach(async () => {
    process.env.MONITOR_ENABLED = 'true';
    process.env.MONITOR_ADMIN_TOKEN = 'test-secret';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MonitorService)
      .useValue({
        resendAll: () => ({ batchId, queued: 2 }),
        resendStatus: () => ({
          batchId,
          chatId: '-82065956827356',
          total: 2,
          sent: 0,
          pending: 2,
          retrying: 0,
        }),
      })
      .compile();
    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    process.env.MONITOR_ENABLED = 'false';
    delete process.env.MONITOR_ADMIN_TOKEN;
  });

  it('requires an admin token and a valid chat ID', async () => {
    await request(app.getHttpServer())
      .post('/monitor/resend-all')
      .send({ chatId: '-82065956827356' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/monitor/resend-all')
      .set('x-monitor-admin-token', 'test-secret')
      .send({ chatId: 'not-a-chat' })
      .expect(400);
  });

  it('queues a batch and exposes its progress', async () => {
    await request(app.getHttpServer())
      .post('/monitor/resend-all')
      .set('x-monitor-admin-token', 'test-secret')
      .send({ chatId: '-82065956827356' })
      .expect(202)
      .expect({ batchId, queued: 2 });
    await request(app.getHttpServer())
      .get(`/monitor/resend-all/${batchId}`)
      .set('x-monitor-admin-token', 'test-secret')
      .expect(200)
      .expect((response) => {
        if (response.body.pending !== 2)
          throw new Error('Expected two pending notifications');
      });
  });

  it('documents the admin header for Swagger UI', () => {
    const schema = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const parameters =
      schema.paths['/monitor/resend-all'].post?.parameters ?? [];
    expect(parameters).toContainEqual(
      expect.objectContaining({ name: 'x-monitor-admin-token', in: 'header' }),
    );
  });
});

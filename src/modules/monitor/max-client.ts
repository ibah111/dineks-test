import { resolve } from 'node:path';

export class MaxClient {
  private readonly ca = Bun.file(
    resolve(process.env.MAX_CA_FILE ?? 'certs/Russian_Trusted_Root_CA.cer'),
  );

  async send(text: string): Promise<string> {
    const token = process.env.BOT_TOKEN_MESSENGER_MAX;
    const chatId = process.env.MAX_CHAT_ID;
    if (!token || !chatId) throw new Error('MAX token or chat ID is missing');
    const response = await fetch(
      `https://platform-api2.max.ru/messages?chat_id=${encodeURIComponent(chatId)}`,
      {
        method: 'POST',
        headers: { Authorization: token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, format: 'markdown' }),
        tls: { ca: this.ca },
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!response.ok) throw new Error(`MAX HTTP ${response.status}`);
    const result = (await response.json()) as {
      message?: { body?: { mid?: string } };
    };
    if (!result.message?.body?.mid)
      throw new Error('MAX response has no message ID');
    return result.message.body.mid;
  }
}

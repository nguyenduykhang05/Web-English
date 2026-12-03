import { env } from '../../config/env.js';

export interface SmsMessage {
  to: string;
  body: string;
  channel?: 'sms' | 'zalo_zns';
}

export interface SmsSendResult {
  delivered: boolean;
  provider: 'mock' | 'webhook';
  messageId?: string;
  reason?: string;
}

export interface SmsProvider {
  sendSms(message: SmsMessage): Promise<SmsSendResult>;
}

export interface CapturedSms extends SmsMessage {
  sentAt: string;
  messageId: string;
}

export class MockSmsProvider implements SmsProvider {
  private readonly outbox: CapturedSms[] = [];

  async sendSms(message: SmsMessage): Promise<SmsSendResult> {
    if (!message.to.trim()) {
      return { delivered: false, provider: 'mock', reason: 'Missing recipient phone number' };
    }
    const messageId = `mock-sms-${Date.now()}-${this.outbox.length + 1}`;
    this.outbox.push({
      ...message,
      sentAt: new Date().toISOString(),
      messageId,
    });
    return { delivered: true, provider: 'mock', messageId };
  }

  getOutbox(): readonly CapturedSms[] {
    return this.outbox;
  }

  clearOutbox(): void {
    this.outbox.length = 0;
  }
}

export class WebhookSmsProvider implements SmsProvider {
  async sendSms(message: SmsMessage): Promise<SmsSendResult> {
    if (!env.SMS_WEBHOOK_URL || !message.to.trim()) {
      return {
        delivered: false,
        provider: 'webhook',
        reason: 'Missing SMS_WEBHOOK_URL or recipient phone',
      };
    }
    try {
      const response = await fetch(env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.SMS_API_KEY ? { Authorization: `Bearer ${env.SMS_API_KEY}` } : {}),
        },
        body: JSON.stringify({
          to: message.to,
          body: message.body,
          channel: message.channel ?? 'sms',
        }),
      });
      if (!response.ok) {
        return { delivered: false, provider: 'webhook', reason: `HTTP ${response.status}` };
      }
      const payload = (await response.json().catch(() => ({}))) as { messageId?: string };
      return {
        delivered: true,
        provider: 'webhook',
        messageId: payload.messageId ?? `webhook-${Date.now()}`,
      };
    } catch {
      return { delivered: false, provider: 'webhook', reason: 'SMS gateway unreachable' };
    }
  }
}

export const mockSmsProvider = new MockSmsProvider();
const webhookSmsProvider = new WebhookSmsProvider();

export function getSmsProvider(): SmsProvider {
  return env.SMS_PROVIDER === 'webhook' && env.SMS_WEBHOOK_URL ? webhookSmsProvider : mockSmsProvider;
}

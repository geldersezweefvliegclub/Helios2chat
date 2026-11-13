import { Injectable, Logger } from '@nestjs/common';
import { chat_v1, gmail_v1, google } from 'googleapis';
import * as fs from 'node:fs';

@Injectable()
export class GoogleService {
  private readonly logger = new Logger(GoogleService.name);
  private readonly credentials: any;

  constructor() {
    const path = process.env.GOOGLE_CREDENTIALS_PATH;
    this.credentials = path && fs.existsSync(path)
      ? JSON.parse(fs.readFileSync(path, { encoding: 'utf8' }))
      : undefined;
  }

  /**
   * Plaats een bericht in een Google Chat space als Chat app.
   * @param space  bv. 'spaces/AAAAxxxxxxx'; standaard GOOGLE_CHAT_SPACE
   */
  async sendChatMessage({
    text,
    space,
    threadKey,
  }: {
    text: string;
    space?: string;
    threadKey?: string;
  }): Promise<chat_v1.Schema$Message | undefined> {
    const parent = space ?? process.env.GOOGLE_CHAT_SPACE;
    if (!parent) {
      throw new Error('Geen Google Chat space opgegeven en GOOGLE_CHAT_SPACE niet gezet');
    }

    if (process.env.VERZENDEN_CHAT === 'false') {
      this.logger.log(`Chat sending disabled. Would send to ${parent}: ${text}`);
      return undefined;
    }

    const chat = this.getChatApi();
    const response = await chat.spaces.messages.create({
      parent,
      ...(threadKey ? { threadKey, messageReplyOption: 'REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD' } : {}),
      requestBody: { text },
    });
    return response.data;
  }

  async sendHtmlEmail({
    to,
    subject,
    html,
    cc,
    bcc,
  }: {
    to?: string;
    subject: string;
    html: string;
    cc?: string[];
    bcc?: string[];
  }): Promise<void> {
    if (process.env.VERZENDEN_EMAIL === 'false') {
      this.logger.log(`Email sending disabled. Would send to: to=${to}, cc=${cc}, bcc=${bcc}`);
      return;
    }

    const gmail = this.getGmailApi();
    const headers = [`From: ${process.env.GOOGLE_ADMIN_EMAIL}`];

    if (to) headers.push(`To: ${to}`);
    if (cc?.length) headers.push(`Cc: ${cc.join(', ')}`);
    if (bcc?.length) headers.push(`Bcc: ${bcc.join(', ')}`);

    headers.push(`Subject: ${subject}`);
    headers.push('MIME-Version: 1.0');
    headers.push('Content-Type: text/html; charset=UTF-8');

    const raw = this.base64UrlEncode(`${headers.join('\n')}\n\n${html}`);

    await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw },
    });
  }

  private getChatApi(): chat_v1.Chat {
    if (!this.credentials) {
      throw new Error('Google credentials not found');
    }

    // Chat app authenticatie: service account zonder domain-wide delegation
    const authClient = new google.auth.JWT({
      email: this.credentials.client_email,
      key: this.credentials.private_key,
      scopes: ['https://www.googleapis.com/auth/chat.bot'],
    });

    return google.chat({ version: 'v1', auth: authClient });
  }

  private getGmailApi(): gmail_v1.Gmail {
    if (!this.credentials) {
      throw new Error('Google credentials not found');
    }

    const authClient = new google.auth.JWT({
      email: this.credentials.client_email,
      key: this.credentials.private_key,
      scopes: ['https://www.googleapis.com/auth/gmail.send'],
      subject: process.env.GOOGLE_ADMIN_EMAIL,
    });

    return google.gmail({ version: 'v1', auth: authClient });
  }

  private base64UrlEncode(str: string): string {
    return Buffer.from(str)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }
}

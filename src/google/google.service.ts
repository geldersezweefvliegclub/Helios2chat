import { Injectable, Logger } from '@nestjs/common';
import { chat_v1, gmail_v1, google, pubsub_v1, workspaceevents_v1 } from 'googleapis';
import * as fs from 'node:fs';
import { bewaarMail, isProductie, omgevingMelding } from '../common/omgeving';
import { chatRegelAfbreking } from '../core/chat-tekst';

// alle berichten lezen in de spaces waar de Chat app lid van is; de beheerder van Google Workspace moet dit goedkeuren
const SCOPE_BERICHTEN_LEZEN = 'https://www.googleapis.com/auth/chat.app.messages.readonly';

@Injectable()
export class GoogleService {
  private readonly logger = new Logger(GoogleService.name);
  private readonly credentials: any;
  private readonly dmSpaces = new Map<string, string>();

  constructor() {
    this.logger.log(omgevingMelding());
    const path = process.env.GOOGLE_CREDENTIALS_PATH;
    this.credentials = path && fs.existsSync(path)
      ? JSON.parse(fs.readFileSync(path, { encoding: 'utf8' }))
      : undefined;
  }

  /**
   * Plaats een bericht in een Google Chat space als Chat app.
   * Regels in text (gescheiden door '\n') komen ook in Google Chat op een eigen regel, zie chatRegelAfbreking.
   * @param space       bv. 'spaces/AAAAxxxxxxx'; standaard GOOGLE_CHAT_SPACE
   * @param threadName  bestaande thread, bv. 'spaces/AAAAxxxxxxx/threads/BBBBxxxx'; bericht wordt een reactie
   * @param threadKey   eigen sleutel voor een thread; de eerste keer wordt de thread aangemaakt
   * @param replyOption standaard REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD als threadName of threadKey gezet is
   */
  async sendChatMessage({
    text,
    space,
    threadName,
    threadKey,
    replyOption,
  }: {
    text: string;
    space?: string;
    threadName?: string;
    threadKey?: string;
    replyOption?: 'REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD' | 'REPLY_MESSAGE_OR_FAIL';
  }): Promise<chat_v1.Schema$Message | undefined> {
    const parent = space ?? process.env.GOOGLE_CHAT_SPACE;
    if (!parent) {
      throw new Error('Geen Google Chat space opgegeven en GOOGLE_CHAT_SPACE niet gezet');
    }

    if (process.env.VERZENDEN_CHAT === 'false') {
      this.logger.log(`Chat sending disabled. Would send to ${parent}: ${text}`);
      return undefined;
    }

    const thread = threadName ? { name: threadName } : threadKey ? { threadKey } : undefined;

    const chat = this.getChatApi();
    const response = await chat.spaces.messages.create({
      parent,
      ...(thread ? { messageReplyOption: replyOption ?? 'REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD' } : {}),
      requestBody: { text: chatRegelAfbreking(text), ...(thread ? { thread } : {}) },
    });
    return response.data;
  }

  /**
   * Stuur een direct bericht (DM) naar een gebruiker als Chat app.
   * Bestaat de DM space nog niet (gebruiker heeft de app nooit toegevoegd), dan wordt die
   * aangemaakt namens de gebruiker via domain-wide delegation (scope chat.spaces.create).
   * @param email  e-mailadres van de gebruiker, bv. 'ict@gezc.org'
   * @param text   in de opmaak van Google Chat: *vet*, _cursief_; iedere '\n' is een nieuwe regel
   */
  async sendDirectMessage({
    email,
    text,
  }: {
    email: string;
    text: string;
  }): Promise<chat_v1.Schema$Message | undefined> {
    if (process.env.VERZENDEN_CHAT === 'false') {
      this.logger.log(`Chat sending disabled. Would send DM to ${email}: ${text}`);
      return undefined;
    }

    const chat = this.getChatApi();
    const parent = await this.getDirectMessageSpace(email);

    // Chat-opmaak in plaats van Markdown (de standaard van onze Chat app): iedere '\n' is dan gewoon een nieuwe regel.
    // In Markdown geeft chatRegelAfbreking in een direct bericht extra lege regels. De types van googleapis kennen
    // markupSyntax mogelijk nog niet, vandaar de cast
    const requestBody = { text, markupSyntax: 'MARKUP_SYNTAX_CHAT' } as chat_v1.Schema$Message;
    const response = await chat.spaces.messages.create({ parent, requestBody });
    return response.data;
  }

  /**
   * Voeg de Chat app toe aan een space, namens een gebruiker (domain-wide delegation, scope chat.memberships.app).
   * De gebruiker moet zelf lid zijn van de space. Is de app al lid, dan gebeurt er niets.
   * @returns true als de app toegevoegd is, false als hij al lid was
   */
  async voegAppToeAanSpace({ space, email }: { space: string; email: string }): Promise<boolean> {
    try {
      await this.getChatApiAsUser(email, 'https://www.googleapis.com/auth/chat.memberships.app').spaces.members.create({
        parent: space,
        requestBody: { member: { name: 'users/app', type: 'BOT' } },
      });
      return true;
    } catch (err) {
      if ((err as { code?: number }).code === 409) return false; // ALREADY_EXISTS
      throw err;
    }
  }

  /** Zoek de DM space tussen gebruiker en Chat app; maak die aan als hij nog niet bestaat. */
  // Via delegation namens de gebruiker, omdat app-authenticatie geen e-mailadres als users/{id} accepteert.
  // spaces.setup geeft een bestaande DM space terug, of maakt hem aan. Resultaat wordt per e-mail gecachet.
  private async getDirectMessageSpace(email: string): Promise<string> {
    const cached = this.dmSpaces.get(email);
    if (cached) return cached;

    const space = await this.getChatApiAsUser(email).spaces.setup({
      requestBody: {
        space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: true },
      },
    });
    if (!space.data?.name) {
      throw new Error(`Ophalen/aanmaken DM space voor ${email} mislukt`);
    }

    this.dmSpaces.set(email, space.data.name);
    return space.data.name;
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
    if (!isProductie()) {
      this.logger.log(bewaarMail({ from: process.env.GOOGLE_ADMIN_EMAIL, to, cc, bcc, subject, html }));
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

  /** Chat API om berichten van gebruikers te lezen, als Chat app. */
  getChatLeesApi(): chat_v1.Chat {
    return google.chat({ version: 'v1', auth: this.getAppAuth(SCOPE_BERICHTEN_LEZEN) });
  }

  /** Google Workspace Events API, voor de abonnementen op berichten in een space. */
  getWorkspaceEventsApi(): workspaceevents_v1.Workspaceevents {
    // chat.bot is nodig om de abonnementen op te vragen, de andere scope om ze te maken en te verlengen
    const auth = this.getAppAuth('https://www.googleapis.com/auth/chat.bot', SCOPE_BERICHTEN_LEZEN);
    return google.workspaceevents({ version: 'v1', auth });
  }

  /** Pub/Sub, waar Google de meldingen over nieuwe berichten op zet. */
  getPubsubApi(): pubsub_v1.Pubsub {
    return google.pubsub({ version: 'v1', auth: this.getAppAuth('https://www.googleapis.com/auth/pubsub') });
  }

  private getAppAuth(...scopes: string[]) {
    if (!this.credentials) {
      throw new Error('Google credentials not found');
    }
    return new google.auth.JWT({ email: this.credentials.client_email, key: this.credentials.private_key, scopes });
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

  /** Chat API namens een gebruiker (domain-wide delegation), voor het aanmaken van een DM en het toevoegen van de app. */
  private getChatApiAsUser(email: string, scope = 'https://www.googleapis.com/auth/chat.spaces.create'): chat_v1.Chat {
    if (!this.credentials) {
      throw new Error('Google credentials not found');
    }

    const authClient = new google.auth.JWT({
      email: this.credentials.client_email,
      key: this.credentials.private_key,
      scopes: [scope],
      subject: email,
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

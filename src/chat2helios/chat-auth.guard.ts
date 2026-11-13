import { CanActivate, ExecutionContext, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import type { Request } from 'express';

const CHAT_ISSUER_EMAIL = 'chat@system.gserviceaccount.com';

/**
 * Controleert dat een request echt van Google Chat komt (Bearer ID token,
 * audience = HTTP endpoint URL van de Chat app).
 */
@Injectable()
export class ChatAuthGuard implements CanActivate {
  private readonly logger = new Logger(ChatAuthGuard.name);
  private readonly client = new OAuth2Client();

  constructor(private readonly configService: ConfigService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.configService.get<string>('GOOGLE_CHAT_VERIFY') === 'false') {
      this.logger.warn('Google Chat token verificatie staat UIT');
      return true;
    }

    const audience = this.configService.get<string>('GOOGLE_CHAT_AUDIENCE');
    if (!audience) {
      this.logger.error('GOOGLE_CHAT_AUDIENCE niet gezet, Chat events worden geweigerd');
      throw new UnauthorizedException();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) {
      throw new UnauthorizedException();
    }

    try {
      const ticket = await this.client.verifyIdToken({ idToken: token, audience });
      const payload = ticket.getPayload();
      if (payload?.email !== CHAT_ISSUER_EMAIL || !payload.email_verified) {
        throw new Error(`Onverwachte afzender: ${payload?.email}`);
      }
      return true;
    } catch (err) {
      this.logger.warn(`Ongeldig Google Chat token: ${err}`);
      throw new UnauthorizedException();
    }
  }
}

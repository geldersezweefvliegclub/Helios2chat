import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ApiService, LoginTokenResponse } from './api.service';

// iedere 10 minuten het access token vernieuwen (access token is 1 uur geldig, refresh token 30 dagen)
const VERNIEUW_CRON = '0 */10 * * * *';

// helios2chat blijft ingelogd bij Helios.js, net als de starttoren (Pegasus):
//  - bij de eerste aanroep die Helios nodig heeft één keer inloggen met inlognaam en wachtwoord
//    (Basic authentication, Login/Login), zie zorgVoorSessie
//  - daarna iedere 10 minuten het access token vernieuwen met het refresh token (Login/refresh, zie vernieuwSessie)
//  - krijgt een aanroep toch een 401, dan vernieuwt de ApiService het token en probeert het opnieuw
//  - alleen als vernieuwen niet lukt (bv. refresh token verlopen of Helios.js herstart) opnieuw inloggen
// Iedere login maakt in Helios.js een nieuw refresh token record aan, daarom niet onnodig inloggen.
@Injectable()
export class LoginService {
  private readonly logger = new Logger(LoginService.name);
  private ingelogd = false;
  private loginBezig: Promise<void> | null = null;   // gelijktijdige login-aanroepen delen één poging

  constructor(private readonly api: ApiService) {
    // herstel na een 401 waarbij vernieuwen niet lukte: volledig opnieuw inloggen
    this.api.setHerlogin(() => this.login().then(() => true, () => false));
  }

  /** Zorg dat er een sessie is: alleen inloggen als we nog geen (of geen bruikbaar) token hebben. */
  async zorgVoorSessie(): Promise<void> {
    if (this.ingelogd && this.api.heeftToken()) {
      return;
    }
    await this.login();
  }

  /** Volledig inloggen met inlognaam en wachtwoord. Gooit een fout als inloggen mislukt. */
  login(): Promise<void> {
    if (!this.loginBezig) {
      this.loginBezig = this.doeLogin().finally(() => (this.loginBezig = null));
    }
    return this.loginBezig;
  }

  private async doeLogin(): Promise<void> {
    // account van deze koppeling (rol Systeem koppeling), HELIOS_USERNAME en HELIOS_PASSWORD in .env
    const username = process.env.HELIOS_USERNAME;
    const password = process.env.HELIOS_PASSWORD;
    if (!username || !password) {
      throw new Error('HELIOS_USERNAME of HELIOS_PASSWORD niet gezet');
    }

    const headers = new Headers({
      Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`,
    });

    try {
      const login = await this.api.get<LoginTokenResponse>('Login/Login', {}, headers);
      if (!login?.Authentication?.AccessToken) {
        throw new Error('Helios Login/Login gaf geen access token, is HELIOS_URL een Helios.js api?');
      }
      this.api.setBearerToken(login.Authentication.AccessToken);
      this.ingelogd = true;
      this.logger.log('Ingelogd bij Helios');
    } catch (e) {
      this.api.setBearerToken();
      this.ingelogd = false;
      this.logger.error(`Inloggen bij Helios mislukt: ${(e as Error)?.message ?? e}`);
      throw e;
    }
  }

  // Houd de sessie in leven: vernieuw het access token met het refresh token. Lukt dat niet, dan opnieuw
  // inloggen. Zonder sessie doen we niets; dan wordt er ingelogd bij de eerstvolgende aanroep die Helios nodig heeft.
  @Cron(VERNIEUW_CRON, { name: 'helios-sessie' })
  async vernieuwSessie(): Promise<boolean> {
    if (!this.ingelogd) {
      return false;
    }
    if (await this.api.vernieuwToken()) {
      return true;
    }
    this.logger.warn('Token vernieuwen mislukt, opnieuw inloggen');
    try {
      await this.login();
      return true;
    } catch {
      return false;   // al gelogd in doeLogin; bij de volgende aanroep of cron opnieuw proberen
    }
  }

  isIngelogd(): boolean {
    return this.ingelogd;
  }
}

// Test van het ingelogd blijven bij Helios.js, tegen een nep Helios.js server:
//  inloggen → 401 → refresh → opnieuw versturen; refresh geweigerd → opnieuw inloggen; bestaande sessie hergebruiken.
// Uitvoeren met: npm test
import 'reflect-metadata';
import { test, before, after, beforeEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { Logger } from '@nestjs/common';
import { ApiService } from './api.service';
import { LoginService } from './login.service';
import { gezondheidProbleem } from '../../mqtt/gezondheid';

// nep Helios.js: houdt bij welke access en refresh tokens geldig zijn en hoe vaak er ingelogd/vernieuwd is
class NepHelios {
  geldigeAccess = new Set<string>();
  geldigeRefresh = new Set<string>();
  logins = 0;
  refreshes = 0;
  ontvangenRefreshCookies: string[] = [];
  private teller = 0;

  reset(): void {
    this.geldigeAccess.clear();
    this.geldigeRefresh.clear();
    this.logins = 0;
    this.refreshes = 0;
    this.ontvangenRefreshCookies = [];
    this.teller = 0;
  }

  private nieuweTokens(res: ServerResponse): void {
    const access = `access-${++this.teller}`;
    const refresh = `refresh-${this.teller}`;
    this.geldigeAccess.add(access);
    this.geldigeRefresh.add(refresh);
    res.setHeader('Set-Cookie', [`Refresh=${refresh}; Path=/; HttpOnly; SameSite=Strict`]);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ Authentication: { AccessToken: access, ExpiresInMs: 3_600_000 } }));
  }

  handle(req: IncomingMessage, res: ServerResponse): void {
    const pad = new URL(req.url ?? '/', 'http://localhost').pathname;
    const auth = req.headers.authorization ?? '';

    if (pad === '/api/Login/Login' && req.method === 'GET') {
      const verwacht = `Basic ${Buffer.from('koppeling:geheim').toString('base64')}`;
      if (auth !== verwacht) {
        res.statusCode = 401;
        return void res.end();
      }
      this.logins++;
      return this.nieuweTokens(res);
    }

    if (pad === '/api/Login/refresh' && req.method === 'POST') {
      this.refreshes++;
      const cookie = /(?:^|;\s*)Refresh=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
      this.ontvangenRefreshCookies.push(cookie);
      if (!cookie || !this.geldigeRefresh.has(cookie)) {
        res.statusCode = 401;
        return void res.end();
      }
      this.geldigeRefresh.delete(cookie);   // sliding expiry: er komt een nieuw refresh token voor in de plaats
      return this.nieuweTokens(res);
    }

    if (pad === '/api/Journaal/GetObjects') {
      const token = auth.startsWith('Bearer ') ? auth.substring(7) : '';
      if (!this.geldigeAccess.has(token)) {
        res.statusCode = 401;
        return void res.end();
      }
      res.setHeader('Content-Type', 'application/json');
      return void res.end(JSON.stringify({ dataset: [{ ID: 1 }] }));
    }

    res.statusCode = 404;
    res.end();
  }
}

const helios = new NepHelios();
let server: Server;
let api: ApiService;
let loginService: LoginService;

const haalJournaal = () => api.get<{ dataset: { ID: number }[] }>('Journaal/GetObjects', { GUID: 'x' });

before(async () => {
  Logger.overrideLogger(false);
  server = createServer((req, res) => helios.handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  process.env.HELIOS_URL = `http://127.0.0.1:${port}/api`;
  process.env.HELIOS_USERNAME = 'koppeling';
  process.env.HELIOS_PASSWORD = 'geheim';
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  helios.reset();
  api = new ApiService();
  loginService = new LoginService(api);
});

test('aanroep met bestaande sessie logt niet opnieuw in', async () => {
  await loginService.zorgVoorSessie();
  await loginService.zorgVoorSessie();
  await haalJournaal();
  await loginService.zorgVoorSessie();
  await haalJournaal();
  assert.equal(helios.logins, 1);
  assert.equal(helios.refreshes, 0);
});

test('gelijktijdige zorgVoorSessie aanroepen delen één login', async () => {
  await Promise.all([loginService.zorgVoorSessie(), loginService.zorgVoorSessie(), loginService.zorgVoorSessie()]);
  assert.equal(helios.logins, 1);
});

test('aanroep zonder sessie logt eerst in', async () => {
  const antwoord = await haalJournaal();
  assert.equal(antwoord.dataset[0].ID, 1);
  assert.equal(helios.logins, 1);
  assert.equal(loginService.isIngelogd(), true);
});

test('inloggen → 401 → refresh → opnieuw versturen', async () => {
  await loginService.zorgVoorSessie();
  helios.geldigeAccess.clear();   // access token verlopen

  const antwoord = await haalJournaal();
  assert.equal(antwoord.dataset[0].ID, 1);
  assert.equal(helios.refreshes, 1);
  assert.equal(helios.logins, 1);
  assert.deepEqual(helios.ontvangenRefreshCookies, ['refresh-1']);
});

test('gelijktijdige 401s delen één refresh', async () => {
  await loginService.zorgVoorSessie();
  helios.geldigeAccess.clear();

  await Promise.all([haalJournaal(), haalJournaal(), haalJournaal()]);
  assert.equal(helios.refreshes, 1);
  assert.equal(helios.logins, 1);
});

test('refresh geweigerd → opnieuw inloggen → opnieuw versturen', async () => {
  await loginService.zorgVoorSessie();
  helios.geldigeAccess.clear();
  helios.geldigeRefresh.clear();   // refresh token verlopen, of Helios.js herstart

  const antwoord = await haalJournaal();
  assert.equal(antwoord.dataset[0].ID, 1);
  assert.equal(helios.refreshes, 1);
  assert.equal(helios.logins, 2);
});

test('vernieuwSessie gebruikt iedere keer het nieuwe refresh token (sliding expiry)', async () => {
  await loginService.zorgVoorSessie();
  assert.equal(await loginService.vernieuwSessie(), true);
  assert.equal(await loginService.vernieuwSessie(), true);
  assert.deepEqual(helios.ontvangenRefreshCookies, ['refresh-1', 'refresh-2']);
  assert.equal(helios.logins, 1);
  await haalJournaal();   // het vernieuwde access token werkt
  assert.equal(helios.refreshes, 2);
});

test('vernieuwSessie: refresh geweigerd → opnieuw inloggen', async () => {
  await loginService.zorgVoorSessie();
  helios.geldigeRefresh.clear();
  assert.equal(await loginService.vernieuwSessie(), true);
  assert.equal(helios.logins, 2);
});

test('vernieuwSessie zonder sessie logt in (er is nog geen refresh token)', async () => {
  assert.equal(await loginService.vernieuwSessie(), true);
  assert.equal(helios.logins, 1);
  assert.equal(helios.refreshes, 0);
  assert.equal(loginService.isIngelogd(), true);
});

test('bewaakSessie logt in zonder sessie en doet niets met een sessie', async () => {
  await loginService.bewaakSessie();
  assert.equal(helios.logins, 1);
  await loginService.bewaakSessie();
  assert.equal(helios.logins, 1);
  assert.equal(helios.refreshes, 0);
});

test('opstarten logt in; zonder sessie is de applicatie niet gezond', async () => {
  loginService.onApplicationBootstrap();
  try {
    assert.equal(gezondheidProbleem(), 'Geen sessie met Helios');   // inloggen loopt nog
    await loginService.bewaakSessie();                                        // deelt de lopende login
    assert.equal(helios.logins, 1);
    assert.equal(gezondheidProbleem(), null);
  } finally {
    loginService.onApplicationShutdown();
  }
  assert.equal(gezondheidProbleem(), null);   // controle na afsluiten verwijderd
});

test('verkeerd wachtwoord: login gooit een fout en er is geen sessie', async () => {
  process.env.HELIOS_PASSWORD = 'fout';
  try {
    await assert.rejects(loginService.zorgVoorSessie());
    assert.equal(loginService.isIngelogd(), false);
    assert.equal(api.heeftToken(), false);
  } finally {
    process.env.HELIOS_PASSWORD = 'geheim';
  }
});

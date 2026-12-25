// Test van het ingelogd blijven bij Helios.js, tegen een nep Helios.js server:
//  inloggen met de sleutel (Login/Systeem), 401 → opnieuw inloggen → opnieuw versturen; bestaande sessie hergebruiken.
// Uitvoeren met: npm test
import 'reflect-metadata';
import { test, before, after, beforeEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { ApiService } from './api.service';
import { LoginService } from './login.service';
import { gezondheidProbleem } from '../../mqtt/gezondheid';

// Sleutel voor de tests, met de controle van de verklaring zoals Helios.js die bij Login/Systeem doet
function maakTestSleutel(inlognaam = 'koppeling') {
  const map = mkdtempSync(path.join(tmpdir(), 'helios-sleutel-'));
  const schrijf = (naam: string) => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const pad = path.join(map, naam);
    writeFileSync(pad, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    return { pad, publicKey };
  };
  const { pad, publicKey } = schrijf('goed.pem');
  const kid = createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
  const gebruikt = new Set<string>();

  return {
    pad,                                // HELIOS_SLEUTEL_PATH
    anderPad: schrijf('anders.pem').pad,   // een sleutel die Helios.js niet kent
    // is dit de body van een geldige, nog niet gebruikte verklaring?
    geldig(body: string): boolean {
      const [kop, inhoud, handtekening] = String(JSON.parse(body).Verklaring).split('.');
      const lees = (deel: string) => JSON.parse(Buffer.from(deel, 'base64url').toString());
      const { alg, kid: ontvangenKid } = lees(kop);
      const { iss, sub, aud, iat, exp, jti } = lees(inhoud);
      const goed = alg === 'EdDSA' && ontvangenKid === kid && iss === inlognaam && sub === inlognaam && aud === 'helios' &&
        Math.abs(iat - Date.now() / 1000) < 5 && exp - iat <= 60 && !!jti && !gebruikt.has(jti) &&
        verify(null, Buffer.from(`${kop}.${inhoud}`), publicKey, Buffer.from(handtekening, 'base64url'));
      gebruikt.add(jti);
      return goed;
    },
    opruimen: () => rmSync(map, { recursive: true, force: true }),
  };
}

// nep Helios.js: houdt bij welke access tokens geldig zijn en hoe vaak er ingelogd is
class NepHelios {
  geldigeAccess = new Set<string>();
  logins = 0;
  private teller = 0;

  reset(): void {
    this.geldigeAccess.clear();
    this.logins = 0;
    this.teller = 0;
  }

  private nieuweTokens(res: ServerResponse): void {
    const access = `access-${++this.teller}`;
    this.geldigeAccess.add(access);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ Authentication: { AccessToken: access, ExpiresInMs: 3_600_000 } }));
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const pad = new URL(req.url ?? '/', 'http://localhost').pathname;
    const auth = req.headers.authorization ?? '';

    if (pad === '/api/Login/Systeem' && req.method === 'POST') {
      let body = '';
      for await (const deel of req) body += deel;
      if (auth || !sleutel.geldig(body)) {
        res.statusCode = 401;
        return void res.end();
      }
      this.logins++;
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

const sleutel = maakTestSleutel();
const helios = new NepHelios();
let server: Server;
let api: ApiService;
let loginService: LoginService;

const haalJournaal = () => api.get<{ dataset: { ID: number }[] }>('Journaal/GetObjects', { GUID: 'x' });

before(async () => {
  Logger.overrideLogger(false);
  server = createServer((req, res) => void helios.handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  process.env.HELIOS_URL = `http://127.0.0.1:${port}/api`;
  process.env.HELIOS_USERNAME = 'koppeling';
  process.env.HELIOS_SLEUTEL_PATH = sleutel.pad;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  sleutel.opruimen();
});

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

test('inloggen → 401 → opnieuw inloggen → opnieuw versturen', async () => {
  await loginService.zorgVoorSessie();
  helios.geldigeAccess.clear();   // access token verlopen

  const antwoord = await haalJournaal();
  assert.equal(antwoord.dataset[0].ID, 1);
  assert.equal(helios.logins, 2);
});

test('gelijktijdige 401s delen één login', async () => {
  await loginService.zorgVoorSessie();
  helios.geldigeAccess.clear();

  await Promise.all([haalJournaal(), haalJournaal(), haalJournaal()]);
  assert.equal(helios.logins, 2);
});

test('vernieuwSessie haalt iedere keer een nieuw access token op', async () => {
  await loginService.zorgVoorSessie();
  assert.equal(await loginService.vernieuwSessie(), true);
  assert.equal(await loginService.vernieuwSessie(), true);
  assert.equal(helios.logins, 3);
  await haalJournaal();   // het vernieuwde access token werkt
});

test('vernieuwSessie zonder sessie logt in', async () => {
  assert.equal(await loginService.vernieuwSessie(), true);
  assert.equal(helios.logins, 1);
  assert.equal(loginService.isIngelogd(), true);
});

test('bewaakSessie logt in zonder sessie en doet niets met een sessie', async () => {
  await loginService.bewaakSessie();
  assert.equal(helios.logins, 1);
  await loginService.bewaakSessie();
  assert.equal(helios.logins, 1);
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

test('onbekende sleutel: login gooit een fout en er is geen sessie', async () => {
  process.env.HELIOS_SLEUTEL_PATH = sleutel.anderPad;
  try {
    await assert.rejects(loginService.zorgVoorSessie());
    assert.equal(loginService.isIngelogd(), false);
    assert.equal(api.heeftToken(), false);
  } finally {
    process.env.HELIOS_SLEUTEL_PATH = sleutel.pad;
  }
});

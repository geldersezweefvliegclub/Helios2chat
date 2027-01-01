// Test van de herinnering voor diensten, met een nep Helios API en een nep Google Chat.
import 'reflect-metadata';
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import { HerinneringDienstenBuilder } from './herinnering-diensten.builder';
import { HerinneringDienstenScheduler } from './herinnering-diensten.scheduler';
import { HerinneringDienstenWorkflowService } from './herinnering-diensten-workflow.service';

Logger.overrideLogger(false);

const AVOND = new Date(2026, 5, 30, 20);   // dinsdag 30 juni: morgen valt in de volgende maand

async function draai(data: { clubdag?: boolean; diensten?: object[]; leden?: object[]; weiger?: string }) {
  const verstuurd: { email: string; text: string }[] = [];
  const aanroepen: { path: string; params: Record<string, string> }[] = [];
  const antwoorden: Record<string, object[]> = {
    'Rooster/GetObjects': [{ CLUB_BEDRIJF: data.clubdag ?? true }],
    'Diensten/GetObjects': data.diensten ?? [],
    'Leden/GetObjects': data.leden ?? [],
  };
  const api = {
    get: async (path: string, params: Record<string, string>) => {
      aanroepen.push({ path, params });
      return { dataset: antwoorden[path] };
    },
  };
  const google = {
    sendDirectMessage: async (bericht: { email: string; text: string }) => {
      if (bericht.email === data.weiger) throw new Error('geweigerd');
      verstuurd.push(bericht);
    },
  };
  const login = { zorgVoorSessie: async () => undefined };
  await new HerinneringDienstenWorkflowService(login as any, api as any, google as any, new HerinneringDienstenBuilder()).run(AVOND);
  return { verstuurd, aanroepen };
}

test('lid met een dienst morgen krijgt een direct bericht', async () => {
  const { verstuurd, aanroepen } = await draai({
    diensten: [{ LID_ID: 1, TYPE_DIENST: 'Ochtend lierist' }],
    leden: [{ ID: 1, NAAM: 'Jan Jansen', VOORNAAM: 'Jan', GMAIL: 'jan.jansen', GOOGLE_LICENTIE: true }],
  });
  assert.deepEqual(aanroepen.slice(0, 2).map((a) => a.params), [
    { BEGIN_DATUM: '2026-07-01', EIND_DATUM: '2026-07-01' },
    { DATUM: '2026-07-01' },
  ]);
  assert.deepEqual(verstuurd, [{
    email: `jan.jansen@${process.env.GOOGLE_DOMAIN || 'gezc.org'}`,
    text: 'Beste Jan,\n\nMorgen woensdag 01-07-2026 staat voor jou de dienst Ochtend lierist ingeroosterd.\n' +
      'Dit bericht sturen we als herinnering.\n\nTot morgen',
  }]);
});

test('geen clubdag: geen berichten', async () => {
  const { verstuurd, aanroepen } = await draai({
    clubdag: false, diensten: [{ LID_ID: 1 }], leden: [{ ID: 1, GMAIL: 'jan' }],
  });
  assert.equal(verstuurd.length, 0);
  assert.equal(aanroepen.length, 1);
});

test('overgeslagen of geweigerde leden houden de andere niet tegen; twee diensten geeft twee berichten', async () => {
  const { verstuurd } = await draai({
    diensten: [{}, { LID_ID: 99 }, { LID_ID: 1 }, { LID_ID: 2 }, { LID_ID: 3 }, { LID_ID: 4 }, { LID_ID: 4 }],
    leden: [
      { ID: 1, NAAM: 'Zonder account', GMAIL: null },
      { ID: 2, NAAM: 'Zonder licentie', GMAIL: 'twee', GOOGLE_LICENTIE: false },
      { ID: 3, NAAM: 'Geweigerd', GMAIL: 'drie@example.org' },
      { ID: 4, NAAM: 'Goed', GMAIL: 'vier@example.org' },
    ],
    weiger: 'drie@example.org',
  });
  assert.deepEqual(verstuurd.map((b) => b.email), ['vier@example.org', 'vier@example.org']);
});

test('mislukt de hele workflow (bv. Helios onbereikbaar), dan krijgt ICT een foutmail', async () => {
  const mails: string[] = [];
  const workflow = { run: async () => { throw new Error('Helios onbereikbaar'); } };
  const errorMail = { sendError: async (onderwerp: string) => { mails.push(onderwerp); } };
  await new HerinneringDienstenScheduler(workflow as any, errorMail as any).handleCron();
  assert.deepEqual(mails, ['Herinnering diensten mislukt']);
});

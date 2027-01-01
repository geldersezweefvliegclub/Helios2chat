// Test van het ontvangen van Google Chat berichten, met een nep Google.
import 'reflect-metadata';
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { BERICHT_GEMAAKT, ChatAbonnementService } from './chat-abonnement.service';
import { CHAT_BERICHT, ChatBerichtEvent } from './chat-bericht.events';
import { ChatBerichtOntvanger } from './chat-bericht.ontvanger';

Logger.overrideLogger(false);

const TOPIC = 'projects/p/topics/chat';
const REACTIE = {
  name: 'spaces/A/messages/1', text: 'Band is vervangen', threadReply: true,
  sender: { name: 'users/1', type: 'HUMAN' }, thread: { name: 'spaces/A/threads/T' },
};

const melding = (ackId: string, data: unknown, type = BERICHT_GEMAAKT) => ({
  ackId,
  message: {
    attributes: { 'ce-type': type },
    data: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)).toString('base64'),
  },
});

function maakOntvanger(meldingen: object[], berichten: Record<string, object | Error>) {
  const bevestigd: string[] = [];
  const events: ChatBerichtEvent[] = [];
  const emitter = new EventEmitter2();
  emitter.on(CHAT_BERICHT, (e: ChatBerichtEvent) => { events.push(e); });
  const google = {
    getPubsubApi: () => ({ projects: { subscriptions: {
      pull: async () => ({ data: { receivedMessages: meldingen } }),
      acknowledge: async (p: any) => { bevestigd.push(...p.requestBody.ackIds); },
    } } }),
    getChatLeesApi: () => ({ spaces: { messages: { get: async ({ name }: { name: string }) => {
      const bericht = berichten[name] ?? Object.assign(new Error('weg'), { code: 404 });
      if (bericht instanceof Error) throw bericht;
      return { data: bericht };
    } } } }),
  };
  const ontvanger = new ChatBerichtOntvanger({} as any, google as any, emitter, {} as any);
  return { haalBerichtenOp: () => ontvanger.haalBerichtenOp('sub'), bevestigd, events, emitter };
}

test('reactie van een gebruiker wordt een event', async () => {
  const o = maakOntvanger([melding('a', { message: { name: REACTIE.name } })], { [REACTIE.name]: REACTIE });
  await o.haalBerichtenOp();
  assert.deepEqual(o.events, [new ChatBerichtEvent('spaces/A', 'spaces/A/threads/T', true, undefined, REACTIE)]);
  assert.deepEqual(o.bevestigd, ['a']);
});

test('citaat telt als reactie, een nieuw of doorgestuurd bericht niet', async () => {
  const nieuw = { ...REACTIE, threadReply: undefined };
  const citeert = (quoteType: string) => ({ ...nieuw, quotedMessageMetadata: { name: 'spaces/A/messages/0', quoteType } });
  for (const [bericht, isReactie, citaat] of [
    [nieuw, false, undefined],
    [citeert('REPLY'), true, 'spaces/A/messages/0'],
    [citeert('FORWARD'), false, undefined],
  ] as const) {
    const o = maakOntvanger([melding('a', { message: { name: REACTIE.name } })], { [REACTIE.name]: bericht });
    await o.haalBerichtenOp();
    assert.deepEqual([o.events[0].isReactie, o.events[0].citaat], [isReactie, citaat]);
  }
});

test('meerdere berichten in één melding (batchCreated)', async () => {
  const tweede = { ...REACTIE, name: 'spaces/A/messages/2' };
  const data = { messages: [{ message: { name: REACTIE.name } }, { message: { name: tweede.name } }] };
  const o = maakOntvanger(
    [melding('a', data, 'google.workspace.chat.message.v1.batchCreated')],
    { [REACTIE.name]: REACTIE, [tweede.name]: tweede },
  );
  await o.haalBerichtenOp();
  assert.deepEqual(o.events.map((e) => e.bericht.name), [REACTIE.name, tweede.name]);
});

test('bericht van een app, verwijderd bericht, ongeldige JSON en andere meldingen: wel bevestigd, geen event', async () => {
  const app = { ...REACTIE, sender: { name: 'users/app', type: 'BOT' } };
  const o = maakOntvanger([
    melding('app', { message: { name: app.name } }),
    melding('weg', { message: { name: 'spaces/A/messages/weg' } }),
    melding('json', '{'),
    melding('verlopen', {}, 'google.workspace.events.subscription.v1.expired'),
  ], { [app.name]: app });
  await o.haalBerichtenOp();
  assert.equal(o.events.length, 0);
  assert.deepEqual(o.bevestigd, ['app', 'weg', 'json', 'verlopen']);
});

test('mislukt een bericht, dan wordt alleen dat niet bevestigd', async () => {
  const o = maakOntvanger([
    melding('fout', { message: { name: 'spaces/A/messages/fout' } }),
    melding('goed', { message: { name: REACTIE.name } }),
  ], { 'spaces/A/messages/fout': Object.assign(new Error('geen rechten'), { code: 403 }), [REACTIE.name]: REACTIE });
  await assert.rejects(o.haalBerichtenOp(), /geen rechten/);
  assert.equal(o.events.length, 1);
  assert.deepEqual(o.bevestigd, ['goed']);
});

test('mislukt de verwerking van het event, dan wordt de melding niet bevestigd', async () => {
  const o = maakOntvanger([melding('a', { message: { name: REACTIE.name } })], { [REACTIE.name]: REACTIE });
  o.emitter.on(CHAT_BERICHT, async () => { throw new Error('Helios onbereikbaar'); });
  await assert.rejects(o.haalBerichtenOp(), /Helios onbereikbaar/);
  assert.deepEqual(o.bevestigd, []);
});

function maakAbonnement(bestaand?: object, topic: string | undefined = TOPIC) {
  const acties: string[] = [];
  const mails: string[] = [];
  const doe = (naam: string) => async () => { acties.push(naam); return { data: {} }; };
  const google = { getWorkspaceEventsApi: () => ({ subscriptions: {
    list: async () => ({ data: { subscriptions: bestaand ? [bestaand] : [] } }),
    create: doe('create'), patch: doe('patch'), reactivate: doe('reactivate'),
  } }) };
  const service = new ChatAbonnementService(
    { get: () => topic } as any, google as any, { spaces: () => ['spaces/A'] } as any,
    { sendError: async (onderwerp: string) => { mails.push(onderwerp); } } as any,
  );
  return { service, acties, mails };
}

test('abonnement: nieuw, verlengen en opnieuw starten', async () => {
  const abonnement = { name: 'subscriptions/1', state: 'ACTIVE', notificationEndpoint: { pubsubTopic: TOPIC } };
  for (const [bestaand, verwacht] of [
    [undefined, ['create']],
    [abonnement, ['patch']],
    [{ ...abonnement, state: 'SUSPENDED' }, ['reactivate', 'patch']],
  ] as const) {
    const a = maakAbonnement(bestaand);
    await a.service.activeerSubscription();
    assert.deepEqual(a.acties, verwacht);
    assert.equal(a.mails.length, 0);
  }
});

test('abonnement op een ander topic blijft staan, met één foutmail', async () => {
  const a = maakAbonnement({ name: 'subscriptions/1', notificationEndpoint: { pubsubTopic: 'projects/p/topics/ander' } });
  await a.service.activeerSubscription();
  await a.service.activeerSubscription();
  assert.deepEqual(a.acties, []);
  assert.equal(a.mails.length, 1);
});

test('zonder topic wordt er niet geabonneerd', async () => {
  const a = maakAbonnement(undefined, '');
  await a.service.activeerSubscription();
  assert.deepEqual(a.acties, []);
});

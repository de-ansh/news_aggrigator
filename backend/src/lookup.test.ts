import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { FastifyInstance } from 'fastify';
import { lookUpRoutes } from './lookup.js';

let app: FastifyInstance;
const asked: string[] = [];
let flaky = 2; // the first look-up of "flaky" times out at both sources

// Stands in for the dictionary and Wikipedia.
const fakeFetch = async (url: string | URL) => {
  const u = String(url);
  asked.push(u);
  if (u.includes('/flaky') && flaky-- > 0) throw new Error('timed out');
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (u.includes('dictionaryapi.dev') && u.endsWith('/serendipity'))
    return json(200, [
      {
        word: 'serendipity',
        phonetics: [{ text: '' }, { text: '/ˌsɛɹ.ən.ˈdɪp.ɪ.ti/' }],
        meanings: [
          { partOfSpeech: 'noun', definitions: [{ definition: 'A combination of events which have come about by chance.', example: 'by serendipity' }, { definition: 'Two' }, { definition: 'Three' }, { definition: 'Four' }] },
        ],
      },
    ]);
  if (u.includes('dictionaryapi.dev')) return json(404, { title: 'No Definitions Found' });
  if (u.includes('wikipedia.org') && u.endsWith('/Serendipity'))
    return json(200, { type: 'standard', title: 'Serendipity', extract: 'Serendipity is an unplanned fortunate discovery.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Serendipity' } } });
  if (u.includes('wikipedia.org') && u.endsWith('/Mercury')) return json(200, { type: 'disambiguation', title: 'Mercury', extract: 'Mercury may refer to:' });
  return json(404, {});
};

before(async () => {
  app = Fastify();
  app.decorateRequest('userEmail', '');
  app.addHook('onRequest', async (request) => {
    request.userEmail = String(request.headers['x-user'] ?? '');
  });
  await app.register(lookUpRoutes, { fetch: fakeFetch as typeof fetch });
  await app.ready();
});
after(() => app.close());

const look = (q: string, user = 'a@x') => app.inject({ method: 'GET', url: `/api/look-up?q=${encodeURIComponent(q)}`, headers: { 'x-user': user } });

test('a word gets its dictionary meanings (3 at most per part of speech) and its Wikipedia summary', async () => {
  const r = (await look('  Serendipity. ')).json();
  assert.equal(r.word, 'serendipity');
  assert.equal(r.phonetic, '/ˌsɛɹ.ən.ˈdɪp.ɪ.ti/');
  assert.deepEqual(r.meanings, [{ partOfSpeech: 'noun', definitions: ['A combination of events which have come about by chance.', 'Two', 'Three'] }]);
  assert.deepEqual(r.wiki, { title: 'Serendipity', extract: 'Serendipity is an unplanned fortunate discovery.', url: 'https://en.wikipedia.org/wiki/Serendipity' });
});

test('a phrase skips the dictionary; a disambiguation page is not a summary; nothing found is an empty answer', async () => {
  asked.length = 0;
  const phrase = (await look('Ada Lovelace')).json();
  assert.ok(asked.every((u) => !u.includes('dictionaryapi.dev')));
  assert.deepEqual(phrase.meanings, []);
  assert.equal((await look('mercury')).json().wiki, null);
  const none = (await look('qwzx')).json();
  assert.deepEqual([none.meanings, none.wiki], [[], null]);
});

test('look-ups are cached, and bad requests are refused', async () => {
  await look('serendipity');
  asked.length = 0;
  await look('Serendipity');
  assert.equal(asked.length, 0);
  assert.equal((await look('')).statusCode, 400);
  assert.equal((await look('one two three four five')).statusCode, 400);
  assert.equal((await look('serendipity', '')).statusCode, 401);
});

test('an answer from a source that failed is not cached, so the next try asks again', async () => {
  await look('flaky');
  asked.length = 0;
  await look('flaky');
  assert.equal(asked.length, 2);
});

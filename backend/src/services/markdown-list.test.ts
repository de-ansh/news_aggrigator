import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headingSlug, linksInMarkdown } from './markdown-list.js';

const md = `# A List of Post-mortems!

## Table of Contents
 - **[Config Errors](#config-errors)**
 - **[Hardware/Power Failures](#hardwarepower-failures)**

## Config Errors

[Allegro](https://allegro.tech/2018/08/postmortem-why-allegro-went-down.html). E-commerce site went down after a traffic spike. The outage was a config error.

[CircleCI](https://discuss.circleci.com/t/incident-report-november-8-2021-jobs-stuck/41890). A deploy changed the type of a field.

[Mystery](https://example.com/outage). Something broke. On 4 October 2023, it was fixed.

[Old](https://example.com/old). No date anywhere.

[Bad](javascript:alert(1)). Not a web link.

## Hardware/Power Failures

[Amazon](https://aws.amazon.com/message/67457/). A power event took out a zone.

## Contributors

* [Someone](https://github.com/someone)
`;

test('heading slugs match GitHub’s anchors', () => {
  assert.equal(headingSlug('Hardware/Power Failures'), 'hardwarepower-failures');
  assert.equal(headingSlug('Config Errors'), 'config-errors');
});

test('links with a description under one heading, titled by name and first sentence, dated when the link or text says', () => {
  const got = linksInMarkdown(md, 'config-errors');
  assert.deepEqual(got.map((e) => e.title), [
    'Allegro: E-commerce site went down after a traffic spike.',
    'CircleCI: A deploy changed the type of a field.',
    'Mystery: Something broke.',
    'Old: No date anywhere.',
  ]);
  assert.deepEqual(got.map((e) => e.publishedAt?.slice(0, 10) ?? null), ['2018-08-01', '2021-11-08', '2023-10-04', null]);
  assert.match(got[0].description, /The outage was a config error\./);
  assert.equal(got[0].url, 'https://allegro.tech/2018/08/postmortem-why-allegro-went-down.html');
});

test('with no heading, every described link in the file; the contents list and bare links are left out', () => {
  assert.deepEqual(linksInMarkdown(md, '').map((e) => e.url.split('/')[2]), ['allegro.tech', 'discuss.circleci.com', 'example.com', 'example.com', 'aws.amazon.com']);
});

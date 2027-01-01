import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleCover } from './article-cover.ts';

test('articleCover: the share picture goes on top unless the text already shows it', () => {
  assert.equal(articleCover('https://cdn.example/c.jpg', '<p>Text only</p>'), 'https://cdn.example/c.jpg');
  assert.equal(articleCover('https://cdn.example/c.jpg?w=1200', '<p>x</p><img src="https://cdn.example/c.jpg?w=600" alt="">'), null);
  assert.equal(articleCover('https://cdn.example/c.jpg', '<img src="https://cdn.example/other.jpg">'), 'https://cdn.example/c.jpg');
  assert.equal(articleCover('', '<p>x</p>'), null);
  assert.equal(articleCover(null, '<p>x</p>'), null);
  assert.equal(articleCover('javascript:alert(1)', '<p>x</p>'), null);
});

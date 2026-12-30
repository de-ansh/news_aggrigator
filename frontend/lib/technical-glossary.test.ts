import { test } from 'node:test';
import assert from 'node:assert/strict';
import { technicalDefinition } from './technical-glossary.ts';

test('common technical terms and aliases have instant local definitions', () => {
  assert.equal(technicalDefinition('“RAG.”')?.term,'RAG');
  assert.equal(technicalDefinition('retrieval-augmented generation')?.term,'RAG');
  assert.equal(technicalDefinition('  CAP   theorem ')?.term,'CAP theorem');
  assert.equal(technicalDefinition('CI/CD')?.term,'CI/CD');
  assert.match(technicalDefinition('JWT')!.definition,/Encoding alone/);
  assert.match(technicalDefinition('SSRF')!.definition,/unintended/);
});
test('unknown, overly broad and hostile selections never guessed', () => {
  for(const value of ['unmadeupterm', '<script>alert(1)</script>', 'tell me all secrets', 'RAG RAG', 'x'.repeat(101), '']) {
    assert.equal(technicalDefinition(value),null);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePhrase, phraseMatches } from '../public/js/logic/phrase.js';
import { seededRng } from './helpers/body.js';

test('a phrase has the requested number of words, twelve by default', () => {
  assert.equal(makePhrase(seededRng(1)).split(' ').length, 12);
  assert.equal(makePhrase(seededRng(1), 5).split(' ').length, 5);
});

test('the same seed gives the same phrase and others differ', () => {
  assert.equal(makePhrase(seededRng(7)), makePhrase(seededRng(7)));
  assert.notEqual(makePhrase(seededRng(7)), makePhrase(seededRng(8)));
});

test('matching ignores case and whitespace', () => {
  assert.equal(phraseMatches('  Foo  BAR ', 'foo bar'), true);
  assert.equal(phraseMatches('foo baz', 'foo bar'), false);
  assert.equal(phraseMatches('', 'foo bar'), false);
});

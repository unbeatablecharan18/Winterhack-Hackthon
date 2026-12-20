// Dependency-free baseline verification using Node 24's TypeScript stripping.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findSecretSantaAssignments as match, validateAssignments as valid } from '../src/matching.ts';
const ids = ['a','b','c','d','e'];
test('restricted perfect matching', () => {
  const blocked = {a:['b'],b:['c'],c:['a'],d:['e'],e:['d']};
  const result = match(ids, blocked, 'test-seed-1');
  assert.ok(result && valid(ids, result, blocked));
});
test('impossible restrictions return null', () => {
  assert.equal(match(ids, {a:['b','c','d','e']}, 'test-seed-2'), null);
});
test('same seed is deterministic', () => {
  assert.deepEqual(match(ids, {}, 'same-seed'), match(ids, {}, 'same-seed'));
});
test('multiple fresh seeds produce valid and different assignments', () => {
  const results = new Set();
  for(let i=0;i<50;i++) {
    const draw=match(ids, {}, String(i));
    assert.ok(draw && valid(ids, draw, {}));
    results.add(JSON.stringify(draw));
  }
  assert.ok(results.size > 1);
});
test('40-person baseline remains valid', () => {
  const ids=Array.from({length:40},(_,i)=>'person-'+i);
  const result=match(ids, {}, 'forty');
  assert.ok(result && valid(ids, result, {}));
});
test('duplicate members rejected', () => {
  assert.throws(()=>match(['a','a'], {}, 'seed'));
});

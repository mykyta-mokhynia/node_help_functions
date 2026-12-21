const { test } = require('node:test');
const assert = require('node:assert/strict');
const { insert, select, where, deleteFrom, update, upsert, camelCaseRow } = require('../dist');

test('strings, SQL separators and old temporary ID prefixes stay data', () => {
  const name = "O'Neil; @temp_id";
  const values = [name, '@id', 'temp_id_1', null, false, 0];
  const query = insert('order', { name, a: values[1], b: values[2], c: null, d: false, e: 0 });
  assert.equal(query.sql, 'INSERT INTO `order` (`name`, `a`, `b`, `c`, `d`, `e`) VALUES (?, ?, ?, ?, ?, ?)');
  assert.deepEqual(query.values, values);
  assert.throws(() => query.values.push('extra'));
});

test('reject invalid identifiers and repeated columns', () => {
  for (const name of ['', 'a.b', 'a b', 'a`b', 'x'.repeat(65)]) assert.throws(() => select(name, ['id']));
  assert.throws(() => select('t', ['a', 'A']));
  assert.throws(() => insert('t', {}));
  assert.throws(() => insert('t', { a: 1, A: 2 }));
});

test('validate at runtime for untyped callers', () => {
  for (const value of [undefined, NaN, Infinity, new Date('bad'), [], {}, Symbol()]) {
    assert.throws(() => insert('t', { value }));
  }
  assert.throws(() => where({ conditions: [{ column: 'id', op: '?', value: 1 }] }));
  assert.throws(() => where({ join: 'other', conditions: [{ column: 'id', value: 1 }] }));
});

test('null and list comparisons keep parameter order', () => {
  const filter = { join: 'OR', conditions: [
    { column: 'x', value: null }, { column: 'y', op: '!=', value: null },
    { column: 'z', op: 'IN', value: [1, 2] }, { column: 'q', op: 'LIKE', value: 'A%' }
  ] };
  assert.deepEqual(select('t', ['id'], filter), {
    kind: 'select',
    sql: 'SELECT `id` FROM `t` WHERE `x` IS NULL OR `y` IS NOT NULL OR `z` IN (?, ?) OR `q` LIKE ?',
    values: [1, 2, 'A%']
  });
});

test('reject empty or ambiguous conditions', () => {
  for (const condition of [{ op: 'IN', value: [] }, { op: 'NOT IN', value: [null] },
    { op: '>', value: null }, { op: 'IN', value: 3 }]) {
    assert.throws(() => where({ conditions: [{ column: 'id', ...condition }] }));
  }
  for (const filter of [undefined, {}, { conditions: [] }, { conditions: Array(1) }]) {
    assert.throws(() => deleteFrom('t', filter));
    assert.throws(() => update('t', { x: 1 }, filter));
  }
});

test('write predicates are bound after the row', () => {
  const f = { conditions: [{ column: 'id', value: 3 }, { column: 'rev', value: 5 }] };
  assert.deepEqual(update('t', { v: 4 }, f).values, [4, 3, 5]);
  assert.equal(deleteFrom('t', f).sql, 'DELETE FROM `t` WHERE `id` = ? AND `rev` = ?');
});

test('upsert updates only requested fields without mutating input', () => {
  const row = Object.freeze({ id: 2, x: 'first', y: 'second' });
  assert.deepEqual(upsert('t', row, ['y', 'x']).values, [2, 'first', 'second', 'second', 'first']);
  assert.throws(() => upsert('t', row, ['missing']));
  assert.throws(() => upsert('t', row, []));
});

test('camel case preserves binary values, rejects collisions and handles special keys', () => {
  const data = Buffer.from('hi');
  assert.equal(camelCaseRow({ photo_data: data }).photoData, data);
  assert.throws(() => camelCaseRow({ first_name: 1, firstName: 2 }));
  assert.equal(Object.getPrototypeOf(camelCaseRow({ ['__proto__']: {} })), Object.prototype);
});

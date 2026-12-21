const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase, insert, select } = require('../dist');
const read = select('t', ['id']);
const write = insert('t', { value: "a;b" });

function fixture(errors = [], rows = []) {
  const calls = [];
  function record(label) {
    calls.push(label);
    if (errors.includes(label)) throw new Error(label);
  }
  const connection = {
    beginTransaction: async () => record('begin'),
    commit: async () => record('commit'),
    rollback: async () => record('rollback'),
    release: () => record('release'),
    destroy: () => record('destroy'),
    execute: async (sql, params) => {
      record(params[0] ?? 'read');
      return [sql.startsWith('SELECT') ? rows : { insertId: calls.length }];
    }
  };
  const db = createDatabase({
    getConnection: async () => { record('acquire'); return connection; },
    execute: connection.execute
  }, { camelCase: true });
  return { calls, db };
}

test('standalone query does not lease a manual connection or split data', async () => {
  const { db, calls } = fixture();
  await db.write(write);
  await assert.rejects(db.write({ sql: ' ', values: [] }));
  assert.deepEqual(calls, ['a;b']);
});

test('read helpers convert all rows and return null for no match', async () => {
  const { db } = fixture([], [{ item_id: 1 }, { item_id: 2 }]);
  assert.deepEqual(await db.all(read), [{ itemId: 1 }, { itemId: 2 }]);
  assert.deepEqual(await db.first(read), { itemId: 1 });
  assert.equal(await fixture().db.first(read), null);
});

test('wrong statement kind fails before execution', async () => {
  const { db, calls } = fixture();
  await assert.rejects(db.write(read), /Invalid statement/);
  await assert.rejects(db.all(write), /Invalid statement/);
  await assert.rejects(db.first(write), /Invalid statement/);
  assert.deepEqual(calls, []);
});

test('transaction returns the callback value and expires its handle', async () => {
  const { db, calls } = fixture();
  let leaked;
  const result = await db.transaction(async tx => {
    leaked = tx;
    return (await tx.write(write)).insertId;
  });
  assert.equal(result, 3);
  await assert.rejects(leaked.write(write), /closed/);
  assert.deepEqual(calls, ['acquire', 'begin', 'a;b', 'commit', 'release']);
});

test('ordered batch stops on first error and rolls back', async () => {
  const { db, calls } = fixture(['second']);
  await assert.rejects(db.batch([write, insert('t', { v: 'second' }), write]), /second/);
  assert.deepEqual(calls, ['acquire', 'begin', 'a;b', 'second', 'rollback', 'release']);
});

test('rollback failure preserves both errors and discards the connection', async () => {
  const { db, calls } = fixture(['a;b', 'rollback']);
  await assert.rejects(db.batch([write]), error => {
    assert.deepEqual(error.errors.map(e => e.message), ['a;b', 'rollback']);
    return error instanceof AggregateError;
  });
  assert.equal(calls.at(-1), 'destroy');
});

for (const stage of ['acquire', 'begin', 'commit']) {
  test(stage + ' failure never releases a suspect connection or retries', async () => {
    const { db, calls } = fixture([stage]);
    await assert.rejects(db.batch([write]), new RegExp(stage));
    assert.equal(calls.at(-1), stage === 'acquire' ? 'acquire' : 'destroy');
    assert.equal(calls.filter(item => item === stage).length, 1);
  });
}

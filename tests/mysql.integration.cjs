const { test } = require('node:test');
const assert = require('node:assert/strict');
const mysql = require('mysql2/promise');
const { createDatabase, insert, select, update, upsert, deleteFrom } = require('../dist');

test('MySQL2 prepared statements and InnoDB transactions', async t => {
  const socketPath = process.env.TEST_MYSQL_SOCKET;
  if (!socketPath) throw new Error('Provide TEST_MYSQL_SOCKET for an isolated MySQL instance');
  // One connection keeps both temporary tables in the same session.
  const pool = mysql.createPool({
    socketPath, user: process.env.TEST_MYSQL_USER || 'root', password: process.env.TEST_MYSQL_PASSWORD || '',
    database: process.env.TEST_MYSQL_DATABASE || 'testing', connectionLimit: 1
  });
  t.after(() => pool.end());
  const db = createDatabase(pool, { camelCase: true });
  await pool.query('CREATE TEMPORARY TABLE helper_courses (id INT AUTO_INCREMENT PRIMARY KEY, course_name VARCHAR(80) UNIQUE, note VARCHAR(80)) ENGINE=InnoDB');
  await pool.query('CREATE TEMPORARY TABLE helper_lessons (course_id INT, title VARCHAR(80)) ENGINE=InnoDB');
  const name = "L'été; @temp_id_1";
  const course = insert('helper_courses', { course_name: name, note: null });
  const list = select('helper_courses', ['id', 'course_name', 'note']);
  const id = await db.transaction(async tx => {
    const { insertId } = await tx.write(course);
    await tx.write(insert('helper_lessons', { course_id: insertId, title: 'First' }));
    return insertId;
  });
  assert.deepEqual(await db.first(select('helper_lessons', ['course_id'])), { courseId: id });
  assert.deepEqual(await db.first(list), { id, courseName: name, note: null });
  await db.write(upsert('helper_courses', { course_name: name, note: 'saved' }, ['note']));
  const byId = { conditions: [{ column: 'id', value: id }] };
  await assert.rejects(db.batch([update('helper_courses', { note: 'discard' }, byId), course]),
    { code: 'ER_DUP_ENTRY' });
  assert.deepEqual(await db.all(list), [{ id, courseName: name, note: 'saved' }]);
  assert.equal((await db.write(deleteFrom('helper_courses', byId))).affectedRows, 1);
  assert.equal(await db.first(list), null);
});

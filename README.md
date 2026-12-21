# Node Help Functions

My personal collection of TypeScript helpers for MySQL2. I use these for CRUD queries and transactions across Node.js projects.

## Local setup

Use Node.js 22 or newer. Run `npm ci` and `npm test` from the repository root.
The snippets below use paths relative to [examples/crud.ts](examples/crud.ts). To reuse the helpers in another project, copy `src/`, install `mysql2` and adjust the relative import.

## Read a course

```ts
import { createPool } from 'mysql2/promise';
import { createDatabase, select } from '../src';

const pool = createPool(process.env.DATABASE_URL!);
const db = createDatabase(pool, { camelCase: true });

async function findCourse(id: number) {
  const query = select('courses', ['id', 'course_name'], {
    conditions: [{ column: 'id', value: id }]
  });
  return db.first<{ id: number; courseName: string }>(query);
}
```

Call `await pool.end()` when your application shuts down. Use object rows and keep multiple statements disabled. The optional generic describes the expected shape. Validate untrusted data separately.

## Save related rows together

```ts
import { insert } from '../src';

async function addCourse(name: string, title: string) {
  return db.transaction(async tx => {
    const { insertId } = await tx.write(insert('courses', { course_name: name }));
    await tx.write(insert('lessons', { course_id: insertId, title }));
    return insertId;
  });
}
```

Use transactional tables such as InnoDB. Await each operation on `tx` inside the callback. A thrown error triggers rollback. A failed commit can have an unknown outcome, so check the stored data before retrying. The session expires when the callback settles.

## API

| Function | Behavior |
| --- | --- |
| `select(table, columns, filter?)` | Select explicit columns. Omit the filter to read all rows. |
| `insert(table, row)` | Insert one non-empty plain object. |
| `upsert(table, row, updateColumns)` | On duplicate key, update only the listed fields from the row. |
| `update(table, row, filter)` and `deleteFrom(table, filter)` | Require a non-empty filter. |
| `where(filter)` | Build a WHERE fragment for inspection or composition. |
| `db.all(query)` and `db.first(query)` | Return an array or its first row, with `null` for a missing first row. Both fetch the full result. |
| `db.write(query)` | Return the driver's result header, including `affectedRows` and `insertId`. |
| `db.batch(writes)` | Execute writes in order in one transaction. Inside a transaction, `tx.batch` shares its connection. |
| `camelCaseRow(row)` | Convert top-level keys only. Collisions throw. |

### Filters and boundaries

```ts
import { update } from '../src';

await db.write(update('courses', { published: true }, {
  join: 'AND',
  conditions: [
    { column: 'id', op: 'IN', value: [1, 2] },
    { column: 'deleted_at', value: null }
  ]
}));
```

- Conditions default to equality and `AND`. Use `OR` explicitly. Operators include `=`, `!=`, `<>`, `<`, `<=`, `>`, `>=`, `LIKE`, `NOT LIKE`, `IN` and `NOT IN`. Lists must be non-empty and contain no nulls.
- Equality and inequality with `null` produce `IS NULL` and `IS NOT NULL`. Other values may be strings, finite numbers, booleans, bigint, valid dates or buffers. Keep buffers and dates unchanged until execution.
- Choose tables and columns from trusted application code. Simple identifiers use ASCII letters, digits and underscores, start with a letter or underscore and have at most 64 characters. Qualified names and expressions are unsupported.
- Pass only builder output to execution methods. A hand-written statement can contain arbitrary SQL. Bind user input as values and check authorization separately. `LIKE` wildcards retain their SQL meaning.

## Development

Run `npm test` for the build, type checks and unit tests. Run `TEST_MYSQL_SOCKET=/path/to/mysql.sock npm run test:mysql` against an isolated MySQL instance with a `testing` database. Override `TEST_MYSQL_USER`, `TEST_MYSQL_PASSWORD` and `TEST_MYSQL_DATABASE` as needed. The integration test uses temporary tables.

See the [migration notes](MIGRATION.md) for changes to the original utilities.

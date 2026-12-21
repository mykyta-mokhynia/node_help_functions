import { deleteFrom, insert, upsert, where } from '@mykyta-mokhynia/mysql2-helpers';

// @ts-expect-error a delete must have a filter
deleteFrom('users');
// @ts-expect-error only supplied columns may be updated
upsert('users', { id: 1 }, ['missing']);
// @ts-expect-error arrays require IN or NOT IN
where({ conditions: [{ column: 'id', value: [1, 2] }] });
// @ts-expect-error undefined is not SQL NULL
insert('users', { name: undefined });

import type { Database } from '@mykyta-mokhynia/mysql2-helpers';
declare const db: Database;
// @ts-expect-error a write cannot be executed as a read
db.all(insert('users', { id: 1 }));

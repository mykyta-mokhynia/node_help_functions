# Migrating from the standalone utilities

Version 0.1.0 replaces the original helpers. Change imports and call sites together.

| Previous API | Replacement |
| --- | --- |
| `pool` and database context | Pass your own promise pool to `createDatabase` and close it on shutdown. |
| `selectQuery` | Use `db.all(select(...))` or `db.first(select(...))`. Enable `camelCase` explicitly if needed. |
| `executeQuery` | Pick `all`, `first` or `write`. Errors reject the promise. Keep custom SQL in your own driver calls. |
| `concatWhereConditionsToQuery` | Pass a filter object to the builder. `where` exposes the fragment and values. |
| `generateUpsertQuery` | Supply explicit update columns to `upsert`. The database enforces unique keys. |
| `dynamicDelete` | Call `deleteFrom` with a non-empty filter. Set `join: 'OR'` to preserve the previous OR behavior. The new default is AND. |
| `determineValue` | Supply native values. Convert numeric strings explicitly if needed. |
| `createOrderedQuery` and `ConnectLastInsert` | Use `db.batch` for independent writes or `db.transaction` and the previous result's `insertId` for dependent rows. |

Strings containing semicolons, `@` or `temp_id` markers stay literal parameters. Replace references to SQL variables with values obtained inside the transaction. Review affected row counts and test rollback before migrating production writes.

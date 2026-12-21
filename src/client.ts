import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Statement } from './query';

export type RecordRow = Record<string, unknown>;

/** Convert top-level result keys only. Keep dates, buffers and JSON values intact. */
export function camelCaseRow(row: RecordRow): RecordRow {
  const out: RecordRow = {};
  for (const [key, value] of Object.entries(row)) {
    const name = key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
    if (Object.hasOwn(out, name)) throw new TypeError('Duplicate result key after camel case conversion');
    Object.defineProperty(out, name, { value, enumerable: true, writable: true, configurable: true });
  }
  return out;
}

export interface Session {
  all<T extends object = RecordRow>(query: Statement<'select'>): Promise<T[]>;
  first<T extends object = RecordRow>(query: Statement<'select'>): Promise<T | null>;
  write(query: Statement<'write'>): Promise<ResultSetHeader>;
  batch(queries: readonly Statement<'write'>[]): Promise<ResultSetHeader[]>;
}

function session(executor: Pick<Pool, 'execute'>, camelCase: boolean, active = () => true): Session {
  function check(query: Statement, kind: 'select' | 'write') {
    if (!active()) throw new Error('Transaction is closed');
    if (query?.kind !== kind || !query.sql?.trim() || !Array.isArray(query.values)) throw new TypeError('Invalid statement');
  }

  async function all<T extends object = RecordRow>(query: Statement<'select'>): Promise<T[]> {
    check(query, 'select');
    const [rows] = await executor.execute<RowDataPacket[]>(query.sql, [...query.values]);
    if (!Array.isArray(rows)) throw new TypeError('Expected a row result');
    return (camelCase ? rows.map(camelCaseRow) : rows) as T[];
  }

  async function write(query: Statement<'write'>) {
    check(query, 'write');
    const [result] = await executor.execute<ResultSetHeader>(query.sql, [...query.values]);
    if (Array.isArray(result)) throw new TypeError('Expected a write result');
    return result;
  }

  return {
    all, write,
    async first<T extends object = RecordRow>(query: Statement<'select'>) {
      return (await all<T>(query))[0] ?? null;
    },
    async batch(queries) {
      const results: ResultSetHeader[] = [];
      for (const query of queries) results.push(await write(query));
      return results;
    }
  };
}

export interface Database extends Session {
  transaction<T>(work: (tx: Session) => Promise<T>): Promise<T>;
}

/** The caller owns the pool. Each transaction leases exactly one connection. */
export function createDatabase(pool: Pool, options: { camelCase?: boolean } = {}): Database {
  const camelCase = options.camelCase ?? false;
  async function transaction<T>(work: (tx: Session) => Promise<T>): Promise<T> {
    const connection = await pool.getConnection();
    let active = false;
    let reusable = false;
    try {
      await connection.beginTransaction();
      active = true;
      let value: T;
      try {
        value = await work(session(connection, camelCase, () => active));
      } catch (error) {
        active = false;
        try {
          await connection.rollback();
          reusable = true;
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], 'Transaction and rollback failed');
        }
        throw error;
      }
      active = false;
      // A lost commit response leaves the outcome unknown. Never retry automatically.
      await connection.commit();
      reusable = true;
      return value;
    } finally {
      if (reusable) connection.release();
      else connection.destroy();
    }
  }
  return {
    ...session(pool, camelCase),
    transaction,
    batch: queries => transaction(tx => tx.batch(queries))
  };
}

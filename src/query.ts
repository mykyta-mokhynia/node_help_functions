export type Value = string | number | boolean | bigint | Date | Buffer | null;
export type Row = Readonly<Record<string, Value>>;
export type Operator = '=' | '!=' | '<>' | '>' | '>=' | '<' | '<=' | 'LIKE' | 'NOT LIKE';
export type Condition =
  | { column: string; op?: Operator; value: Value }
  | { column: string; op: 'IN' | 'NOT IN'; value: readonly Exclude<Value, null>[] };
export type Filter = { conditions: readonly Condition[]; join?: 'AND' | 'OR' };

type Kind = 'select' | 'write' | 'where';
export interface Statement<K extends Kind = Kind> {
  readonly kind: K;
  readonly sql: string;
  readonly values: readonly Value[];
}

function identifier(name: string): string {
  if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) {
    throw new TypeError('Expected a simple SQL identifier of at most 64 characters');
  }
  return '`' + name + '`';
}

function checked(value: unknown): Value {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      typeof value === 'bigint' || Buffer.isBuffer(value) ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      (value instanceof Date && Number.isFinite(value.getTime()))) return value;
  throw new TypeError('Unsupported SQL parameter');
}

function statement<K extends Kind>(kind: K, sql: string, values: Value[]): Statement<K> {
  return Object.freeze({ kind, sql, values: Object.freeze(values.map(checked)) });
}

function columns(names: readonly string[]): string[] {
  if (!Array.isArray(names) || !names.length) throw new TypeError('Expected at least one column');
  const quoted = Array.from(names, identifier);
  if (new Set(quoted.map(name => name.toLowerCase())).size !== quoted.length) {
    throw new TypeError('Duplicate column');
  }
  return quoted;
}

function fields(row: Row) {
  if (!row || typeof row !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(row))) {
    throw new TypeError('Expected a plain row object');
  }
  const names = Object.keys(row);
  return { names, quoted: columns(names), values: names.map(name => checked(row[name]!)) };
}

const operators = new Set(['=', '!=', '<>', '>', '>=', '<', '<=', 'LIKE', 'NOT LIKE']);

export function where(filter: Filter): Statement<'where'> {
  const { conditions, join = 'AND' } = filter;
  if (!Array.isArray(conditions) || !conditions.length) throw new TypeError('A non-empty filter is required');
  if (join !== 'AND' && join !== 'OR') throw new TypeError('Invalid filter join');
  const values: Value[] = [];
  const clauses = Array.from(conditions, ({ column, op = '=', value }: Condition) => {
    const name = identifier(column);
    if (op === 'IN' || op === 'NOT IN') {
      if (!Array.isArray(value) || !value.length) throw new TypeError('Expected a non-empty list');
      const marks = Array.from(value, item => {
        if (item == null) throw new TypeError('List items cannot be null');
        values.push(item);
        return '?';
      });
      return `${name} ${op} (${marks.join(', ')})`;
    }
    if (!operators.has(op)) throw new TypeError('Invalid comparison operator');
    if (value === null) {
      if (op === '=') return `${name} IS NULL`;
      if (op === '!=' || op === '<>') return `${name} IS NOT NULL`;
      throw new TypeError('Invalid comparison with null');
    }
    values.push(checked(value));
    return `${name} ${op} ?`;
  });
  return statement('where', 'WHERE ' + clauses.join(` ${join} `), values);
}

export function select(table: string, names: readonly string[], filter?: Filter): Statement<'select'> {
  const suffix = filter === undefined ? undefined : where(filter);
  return statement('select', `SELECT ${columns(names).join(', ')} FROM ${identifier(table)}` +
    (suffix ? ' ' + suffix.sql : ''), suffix ? [...suffix.values] : []);
}

function insertion(table: string, row: Row) {
  const data = fields(row);
  const marks = data.names.map(() => '?').join(', ');
  return { ...data, sql: `INSERT INTO ${identifier(table)} (${data.quoted.join(', ')}) VALUES (${marks})` };
}

export function insert(table: string, row: Row): Statement<'write'> {
  const { sql, values } = insertion(table, row);
  return statement('write', sql, values);
}

/** Update only explicitly selected fields. Never infer unique keys from a column name. */
export function upsert<T extends Row>(table: string, row: T, update: readonly (keyof T & string)[]): Statement<'write'> {
  const data = insertion(table, row);
  const assignments = columns(update).map(name => `${name} = ?`);
  for (const name of update) {
    const index = data.names.indexOf(name);
    if (index < 0) throw new TypeError('Update column missing from insert');
    data.values.push(data.values[index]!);
  }
  return statement('write', `${data.sql} ON DUPLICATE KEY UPDATE ${assignments.join(', ')}`, data.values);
}

export function update(table: string, row: Row, filter: Filter): Statement<'write'> {
  const { quoted, values } = fields(row);
  const suffix = where(filter);
  const assignments = quoted.map(name => `${name} = ?`).join(', ');
  return statement('write', `UPDATE ${identifier(table)} SET ${assignments} ${suffix.sql}`, [...values, ...suffix.values]);
}

export function deleteFrom(table: string, filter: Filter): Statement<'write'> {
  const { sql, values } = where(filter);
  return statement('write', `DELETE FROM ${identifier(table)} ${sql}`, [...values]);
}

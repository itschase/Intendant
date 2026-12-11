import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { URL } from 'node:url';

// Real SQLite execution, with a D1-shaped adapter for code tests. This does not
// claim workerd, Miniflare, network or production compatibility.
export function sqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(dir).filter(n => n.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL(name, dir), 'utf8'));
  function prepare(sql: string, values: SQLInputValue[] = []) {
    return {
      bind: (...args: SQLInputValue[]) => prepare(sql, args),
      first: async (column?: string) => {
        const row = sqlite.prepare(sql).get(...values);
        return (column ? row?.[column] : row) ?? null;
      },
      all: async () => ({ success: true, results: sqlite.prepare(sql).all(...values), meta: {} }),
      run: async () => {
        const statement = sqlite.prepare(sql);
        if (statement.columns().length) {
          const results = statement.all(...values);
          const changes = /^\s*(SELECT|EXPLAIN)\b/i.test(sql) ? 0 : Number(sqlite.prepare('SELECT changes() AS count').get()?.count ?? 0);
          return { success: true, results, meta: { changes } };
        }
        const result = statement.run(...values);
        return { success: true, results: [], meta: { changes: Number(result.changes) } };
      },
    };
  }
  let batchQueue: Promise<unknown> = Promise.resolve();
  const db = {
    prepare,
    batch: (statements: Array<ReturnType<typeof prepare>>) => {
      const execute = async () => {
      sqlite.exec('BEGIN');
      try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec('COMMIT'); return results; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
      };
      const result = batchQueue.then(execute);
      batchQueue = result.then(() => undefined, () => undefined);
      return result;
    },
  } as unknown as D1Database;
  return { db, sqlite, close: () => sqlite.close() };
}

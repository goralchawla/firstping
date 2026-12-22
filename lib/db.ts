import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { PoolClient } from "pg";
import { withPostgres } from "./postgres.ts";

export type Row = Record<string, any>;
type Param = SQLInputValue;
export interface Statement {
  all(...values: Param[]): Promise<Row[]>;
  get(...values: Param[]): Promise<Row | undefined>;
  run(...values: Param[]): Promise<{ changes: number }>;
}
export interface Database {
  prepare(sql: string): Statement;
  transaction<T>(action: (db: Database) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

function sqliteStatements(db: DatabaseSync, sql: string): Statement {
  const statement = db.prepare(sql);
  return {
    all: async (...values) => statement.all(...values).map(row => ({ ...row })),
    get: async (...values) => {
      const row = statement.get(...values);
      return row && { ...row };
    },
    run: async (...values) => ({ changes: Number(statement.run(...values).changes) }),
  };
}

// Serialize transactions on each local connection. Other operations wait for
// that transaction to finish, preventing concurrent requests from sharing it.
export function sqliteDatabase(db: DatabaseSync): Database {
  let tail: Promise<unknown> = Promise.resolve();
  const queue = <T>(action: () => Promise<T>) => {
    const result = tail.then(action);
    tail = result.catch(() => undefined);
    return result;
  };
  const direct: Database = {
    prepare: sql => sqliteStatements(db, sql),
    exec: async sql => { db.exec(sql); },
    close: async () => { db.close(); },
    transaction: async action => action(direct),
  };
  return {
    prepare: sql => ({
      all: (...values) => queue(() => direct.prepare(sql).all(...values)),
      get: (...values) => queue(() => direct.prepare(sql).get(...values)),
      run: (...values) => queue(() => direct.prepare(sql).run(...values)),
    }),
    exec: sql => queue(() => direct.exec(sql)),
    close: () => queue(() => direct.close()),
    transaction: action => queue(async () => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await action(direct);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }),
  };
}

function postgresStatements(client: PoolClient, sql: string): Statement {
  let index = 0;
  // Application SQL uses positional question-mark placeholders.
  const query = sql.replace(/\?/g, () => "$" + ++index)
    .replace(/\binstr\(/gi, "strpos(");
  return {
    all: async (...values) => (await client.query(query, values)).rows,
    get: async (...values) => (await client.query(query, values)).rows[0],
    run: async (...values) => ({ changes: (await client.query(query, values)).rowCount ?? 0 }),
  };
}

function transactionDatabase(client: PoolClient): Database {
  const db: Database = {
    prepare: sql => postgresStatements(client, sql),
    exec: async sql => { await client.query(sql); },
    close: async () => {},
    transaction: action => action(db),
  };
  return db;
}

export function postgresDatabase(): Database {
  const transaction = <T>(action: (db: Database) => Promise<T>) =>
    withPostgres(async client => {
      // Serialize writes across the application and scheduled worker. Database
      // transactions are short and never wrap HTTP calls to employer boards.
      await client.query("SELECT pg_advisory_xact_lock(417239161)");
      return action(transactionDatabase(client));
    });
  return {
    prepare: sql => ({
      all: (...values) => transaction(db => db.prepare(sql).all(...values)),
      get: (...values) => transaction(db => db.prepare(sql).get(...values)),
      run: (...values) => transaction(db => db.prepare(sql).run(...values)),
    }),
    transaction,
    exec: sql => transaction(db => db.exec(sql)),
    close: async () => {},
  };
}

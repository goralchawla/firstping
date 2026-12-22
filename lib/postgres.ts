import { Pool, types, type PoolClient } from "pg";

// Counts and millisecond timestamps fit safely in the application's number range.
types.setTypeParser(20, value => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error("Database integer exceeds safe range");
  return number;
});

let pool: Pool | undefined;

export function postgresPool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing");
  return pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    max: 3,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
  });
}

// The transaction-mode pooler may reassign the underlying server connection
// between transactions, so scope the search path to each transaction.
export async function withPostgres<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await postgresPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = firstping, pg_catalog");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

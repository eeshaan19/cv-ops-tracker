// Database connection.
//   DATABASE_URL set   → PostgreSQL through node-postgres (production, or a local server).
//   DATABASE_URL unset → PGlite: real PostgreSQL running inside this Node process, stored
//                        in ./.data/pglite. Only one process can open it at a time.
//
// Two ways to run SQL:
//   withSystem(fn)      → as the database owner. Only for sign-in, seeding and scheduled jobs.
//   withUser(user, fn)  → inside a transaction as role cvops_app with the user's id and role
//                         set, so row-level security and triggers apply.

import "server-only";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Role } from "@/lib/types";
import { SCHEMA_SQL } from "./schema";

export interface QueryResult<R = Record<string, unknown>> {
  rows: R[];
  affected: number;
}
export type Q = <R = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<QueryResult<R>>;

interface Driver {
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  /** Run a multi-statement script inside one transaction, after q-based checks. */
  script<T>(fn: (q: Q, run: (sql: string) => Promise<void>) => Promise<T>): Promise<T>;
}

// Applying the schema takes a second or two; do it only when it changed. A hash of the
// schema text is stored, and an advisory lock stops two cold-starting servers racing.
const SCHEMA_HASH = createHash("sha256").update(SCHEMA_SQL).digest("hex");
async function migrate(d: Driver) {
  await d.script(async (q, run) => {
    await q("select pg_advisory_xact_lock(727401)");
    await q("create table if not exists schema_meta (id int primary key check (id = 1), hash text not null, applied_at timestamptz not null default now())");
    await q("alter table schema_meta enable row level security");
    const cur = (await q<{ hash: string }>("select hash from schema_meta where id = 1")).rows[0]?.hash;
    if (cur === SCHEMA_HASH) return;
    await run(SCHEMA_SQL);
    await q("insert into schema_meta (id, hash) values (1, $1) on conflict (id) do update set hash = excluded.hash, applied_at = now()", [SCHEMA_HASH]);
    console.info("[db] schema applied");
  });
}

const DATE = 1082;
const TIMESTAMPTZ = 1184;
const INT8 = 20;
const toIso = (v: string) => new Date(v).toISOString();

async function pgliteDriver(): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir, {
    parsers: { [DATE]: (v: string) => v, [TIMESTAMPTZ]: toIso, [INT8]: (v: string) => Number(v) },
  });
  return {
    async tx(fn) {
      return db.transaction(async (t) => {
        const q: Q = async (text, params) => {
          const r = await t.query(text, params as unknown[]);
          return { rows: r.rows as never[], affected: r.affectedRows ?? 0 };
        };
        return fn(q);
      });
    },
    async exec(sql) {
      await db.exec(sql);
    },
    async script(fn) {
      return db.transaction(async (t) => {
        const q: Q = async (text, params) => {
          const r = await t.query(text, params as unknown[]);
          return { rows: r.rows as never[], affected: r.affectedRows ?? 0 };
        };
        return fn(q, async (sql) => {
          await t.exec(sql);
        });
      });
    },
  };
}

/** TLS for hosted Postgres: always verify the server. DATABASE_CA_CERT adds a private CA (Supabase). */
function pgConnection(raw: string) {
  const url = new URL(raw);
  for (const k of ["sslmode", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat", "ssl"]) url.searchParams.delete(k);
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
  const mode = process.env.DATABASE_SSL ?? (local ? "disable" : "verify");
  if (mode === "disable") {
    if (!local) throw new Error("DATABASE_SSL=disable is only allowed for a database on this machine");
    return { connectionString: url.toString(), ssl: false as const };
  }
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) } };
}

async function pgDriver(url: string): Promise<Driver> {
  const pg = await import("pg");
  pg.types.setTypeParser(DATE, (v) => v);
  pg.types.setTypeParser(TIMESTAMPTZ, toIso);
  pg.types.setTypeParser(INT8, (v) => Number(v));
  // Serverless: each instance keeps only a few connections. Use the pooler URL (port 6543 on Supabase).
  const pool = new pg.Pool({
    ...pgConnection(url),
    max: Number(process.env.DATABASE_POOL_MAX ?? 3),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  return {
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const q: Q = async (text, params) => {
          const r = await client.query(text, params as unknown[]);
          return { rows: r.rows as never[], affected: r.rowCount ?? 0 };
        };
        const out = await fn(q);
        await client.query("commit");
        return out;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async script(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const q: Q = async (text, params) => {
          const r = await client.query(text, params as unknown[]);
          return { rows: r.rows as never[], affected: r.rowCount ?? 0 };
        };
        const out = await fn(q, async (sql) => {
          await client.query(sql); // no parameters: simple protocol, many statements allowed
        });
        await client.query("commit");
        return out;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

// One driver per process, kept across dev hot-reloads.
const g = globalThis as unknown as { __cvopsDb?: Promise<Driver> };

async function init(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  const driver = url ? await pgDriver(url) : await pgliteDriver();
  await migrate(driver);
  const { seedIfConfigured } = await import("./seed");
  await seedIfConfigured(driver);
  return driver;
}

export function driver(): Promise<Driver> {
  if (!g.__cvopsDb) {
    g.__cvopsDb = init();
    g.__cvopsDb.catch(() => {
      g.__cvopsDb = undefined; // let the next request retry
    });
  }
  return g.__cvopsDb;
}

export async function withSystem<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  return (await driver()).tx(fn);
}

export async function withUser<T>(user: { id: string; role: Role }, fn: (q: Q) => Promise<T>): Promise<T> {
  return (await driver()).tx(async (q) => {
    await q("set local role cvops_app");
    await q("select set_config('app.user_id', $1, true), set_config('app.user_role', $2, true)", [user.id, user.role]);
    return fn(q);
  });
}

export type { Driver };

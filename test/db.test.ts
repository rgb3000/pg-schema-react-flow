// Runs introspectSchema against a real Postgres, as a role with no table
// privileges, through pg, postgres.js and Kysely. Needs PSD_TEST_DATABASE_URL
// (a superuser on a throwaway server); `pnpm test:db` starts one in Docker.
// Also refreshes test/fixtures/{small,large}.json, which the layout tests and
// the demo read.
import { readFileSync, writeFileSync } from "node:fs"
import { CompiledQuery, Kysely, PostgresDialect } from "kysely"
import pg from "pg"
import postgres from "postgres"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { introspectSchema, type QueryFn } from "../src/server/index"
import type { SchemaSnapshot } from "../src/types"

const adminUrl = process.env["PSD_TEST_DATABASE_URL"]
const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url)
const READER = "psd_reader"

function withDatabase(url: string, database: string, user?: string): string {
  const parsed = new URL(url)
  parsed.pathname = `/${database}`
  if (user) {
    parsed.username = user
    parsed.password = user
  }
  return parsed.toString()
}

async function setUp(url: string) {
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  await admin.query(`DROP DATABASE IF EXISTS psd_small`)
  await admin.query(`DROP DATABASE IF EXISTS psd_large`)
  await admin.query(`DROP ROLE IF EXISTS ${READER}`)
  // A login role with no privileges on any table or schema.
  await admin.query(`CREATE ROLE ${READER} LOGIN PASSWORD '${READER}'`)
  await admin.query(`CREATE DATABASE psd_small`)
  await admin.query(`CREATE DATABASE psd_large`)
  await admin.end()

  for (const [db, file] of [
    ["psd_small", "small.sql"],
    ["psd_large", "large.sql"],
  ] as const) {
    const client = new pg.Client({ connectionString: withDatabase(url, db) })
    await client.connect()
    await client.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`)
    await client.query(readFileSync(fixture(file), "utf8"))
    // A column that is dropped later must not show up.
    if (db === "psd_small") {
      await client.query(`ALTER TABLE tags ADD COLUMN obsolete text`)
      await client.query(`ALTER TABLE tags DROP COLUMN obsolete`)
    }
    await client.end()
  }
}

describe.skipIf(!adminUrl)("introspectSchema against Postgres", () => {
  const url = adminUrl ?? ""
  const closers: (() => Promise<unknown>)[] = []

  const viaPg = (db: string): QueryFn => {
    const pool = new pg.Pool({ connectionString: withDatabase(url, db, READER) })
    closers.push(() => pool.end())
    return (sql, params) => pool.query(sql, params).then((r) => r.rows)
  }
  const viaPostgresJs = (db: string): QueryFn => {
    const sql = postgres(withDatabase(url, db, READER), { max: 2, onnotice: () => {} })
    closers.push(() => sql.end())
    return (query, params) => sql.unsafe(query, params as never[])
  }
  const viaKysely = (db: string): QueryFn => {
    const kysely = new Kysely<unknown>({
      dialect: new PostgresDialect({
        pool: new pg.Pool({ connectionString: withDatabase(url, db, READER) }),
      }),
    })
    closers.push(() => kysely.destroy())
    return (sql, params) =>
      kysely
        .executeQuery(CompiledQuery.raw(sql, params))
        .then((r) => r.rows as Record<string, unknown>[])
  }

  let large: SchemaSnapshot
  let small: SchemaSnapshot

  beforeAll(async () => {
    await setUp(url)
    large = await introspectSchema(viaPg("psd_large"))
    small = await introspectSchema(viaPg("psd_small"))
    writeFileSync(fixture("large.json"), `${JSON.stringify(large, null, 2)}\n`)
    writeFileSync(fixture("small.json"), `${JSON.stringify(small, null, 2)}\n`)
  }, 60_000)

  afterAll(async () => {
    for (const close of closers) await close()
  })

  it("the role really has no table rights, and information_schema hides everything", async () => {
    const client = new pg.Client({ connectionString: withDatabase(url, "psd_large", READER) })
    await client.connect()
    const visible = await client.query(
      `SELECT count(*)::int AS n FROM information_schema.tables
       WHERE table_schema NOT IN ('pg_catalog', 'information_schema')`
    )
    expect(visible.rows[0]?.n).toBe(0)
    await expect(client.query(`SELECT 1 FROM auth.users`)).rejects.toThrow(/permission denied/)
    await client.end()
  })

  it("sees every table in every schema through the catalogs", () => {
    const schemas = [...new Set(large.tables.map((t) => t.schema))]
    expect(schemas).toEqual(["auth", "billing", "catalog", "content", "ops", "public"])
    expect(large.tables).toHaveLength(90) // 89 declared tables plus one partition
    expect(new Set(large.tables.map((t) => t.id)).size).toBe(large.tables.length)
    expect(small.tables.map((t) => t.id)).toEqual([
      "public.categories",
      "public.comments",
      "public.post_tags",
      "public.posts",
      "public.profiles",
      "public.sessions",
      "public.tags",
      "public.users",
    ])
  })

  it("gives the same snapshot through pg, postgres.js and Kysely", async () => {
    expect(await introspectSchema(viaPostgresJs("psd_large"))).toEqual(large)
    expect(await introspectSchema(viaKysely("psd_large"))).toEqual(large)
    expect(await introspectSchema(viaPostgresJs("psd_small"))).toEqual(small)
  })

  it("keeps composite, cross-schema and self-referencing keys", () => {
    const rel = (id: string) => large.relations.find((r) => r.id === id)
    expect(rel("public.shipment_items/shipment_items_order_id_line_no_fkey")).toMatchObject({
      fromColumns: ["order_id", "line_no"],
      toTable: "public.order_items",
      toColumns: ["order_id", "line_no"],
      onDelete: "CASCADE",
    })
    expect(rel("catalog.reviews/reviews_author_id_fkey")).toMatchObject({
      toTable: "auth.users",
      onDelete: "SET NULL",
    })
    expect(rel("content.comments/comments_parent_id_fkey")).toMatchObject({
      toTable: "content.comments",
    })
    const pk = large.tables
      .find((t) => t.id === "public.order_items")
      ?.columns.filter((c) => c.isPk)
      .map((c) => c.name)
    expect(pk).toEqual(["order_id", "line_no"])
  })

  it("lists a partitioned table and its partition once each, with one foreign key", () => {
    expect(large.tables.filter((t) => t.id === "billing.usage_records")).toHaveLength(1)
    expect(large.tables.filter((t) => t.id === "billing.usage_records_2026")).toHaveLength(1)
    const toSubscriptions = large.relations.filter(
      (r) => r.toTable === "billing.subscriptions" && r.fromTable.startsWith("billing.usage_records")
    )
    expect(toSubscriptions.map((r) => r.fromTable)).toEqual(["billing.usage_records"])
  })

  it("reads types, defaults, nullability and indexes", () => {
    const table = (id: string) => small.tables.find((t) => t.id === id)
    const posts = table("public.posts")
    expect(posts?.columns.find((c) => c.name === "status")).toMatchObject({
      type: "post_status",
      nullable: false,
      // Schema-qualified: the reader has no USAGE on public, so it is not on its search_path.
      default: "'draft'::public.post_status",
    })
    expect(posts?.columns.find((c) => c.name === "published_at")).toMatchObject({
      type: "timestamptz",
      nullable: true,
    })
    expect(table("public.profiles")?.columns.find((c) => c.name === "links")?.type).toBe("text[]")
    expect(table("public.categories")?.columns.find((c) => c.name === "slug")?.type).toBe("varchar")
    expect(posts?.indexes).toEqual([
      { name: "posts_author_published_idx", columns: ["author_id", "published_at"], unique: false },
      { name: "posts_lower_title_idx", columns: ["lower(title)"], unique: false },
    ])
    expect(table("public.tags")?.indexes).toEqual([
      { name: "tags_name_key", columns: ["name"], unique: true },
    ])
    expect(table("public.tags")?.columns.map((c) => c.name)).toEqual(["id", "name"])
  })

  it("filters schemas", async () => {
    const query = viaPg("psd_large")
    const auth = await introspectSchema(query, { schemas: ["auth"] })
    expect(auth.tables).toHaveLength(12)
    expect(auth.relations.every((r) => r.toTable.startsWith("auth."))).toBe(true)
    const noOps = await introspectSchema(query, { excludeSchemas: ["ops", "content"] })
    expect(noOps.tables.some((t) => t.schema === "ops" || t.schema === "content")).toBe(false)
    expect(noOps.tables).toHaveLength(90 - 14 - 15)
    // A foreign key into an excluded schema leaves the FK flag but no relation.
    const both = await introspectSchema(query, { schemas: ["catalog", "auth"], excludeSchemas: ["auth"] })
    const reviews = both.tables.find((t) => t.id === "catalog.reviews")
    expect(reviews?.columns.find((c) => c.name === "author_id")?.isFk).toBe(true)
    expect(both.relations.some((r) => r.toTable.startsWith("auth."))).toBe(false)
  })
})

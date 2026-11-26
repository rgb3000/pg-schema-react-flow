import type { SchemaSnapshot } from "../types"
import { assembleSnapshot } from "./assemble"
import { COLUMNS_SQL, CONSTRAINTS_SQL, INDEXES_SQL, TABLES_SQL } from "./sql"

export { assembleSnapshot, type CatalogRows } from "./assemble"
export type * from "../types"

/**
 * Runs one SQL statement with `$1`-style parameters and resolves to its rows.
 *
 * - pg:          `(sql, params) => pool.query(sql, params).then((r) => r.rows)`
 * - postgres.js: `(query, params) => sql.unsafe(query, params as never[])`
 * - Kysely:      `(sql, params) => db.executeQuery(CompiledQuery.raw(sql, params)).then((r) => r.rows as Record<string, unknown>[])`
 */
export type QueryFn = (
  sql: string,
  params: unknown[]
) => PromiseLike<readonly Record<string, unknown>[]>

export type IntrospectOptions = {
  /** Only these schemas. Default: every schema except the system ones. */
  schemas?: string[] | undefined
  /** Leave these schemas out (applied after `schemas`). */
  excludeSchemas?: string[] | undefined
}

/**
 * Reads tables, columns, keys and indexes from pg_catalog. Needs no
 * privileges on the tables themselves, so a read-only or restricted role sees
 * every table. System schemas (`pg_catalog`, `information_schema`, `pg_toast*`,
 * `pg_temp*`) are left out unless `schemas` names them.
 */
export async function introspectSchema(
  query: QueryFn,
  options: IntrospectOptions = {}
): Promise<SchemaSnapshot> {
  const params = [
    options.schemas ? JSON.stringify(options.schemas) : null,
    options.excludeSchemas?.length ? JSON.stringify(options.excludeSchemas) : null,
  ]
  const [tables, columns, constraints, indexes] = await Promise.all([
    query(TABLES_SQL, params),
    query(COLUMNS_SQL, params),
    query(CONSTRAINTS_SQL, params),
    query(INDEXES_SQL, params),
  ])
  return assembleSnapshot({ tables, columns, constraints, indexes })
}

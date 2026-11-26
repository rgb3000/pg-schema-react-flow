import { describe, expect, it } from "vitest"
import { assembleSnapshot, type CatalogRows } from "../src/server/index"

const t = (table_schema: string, table_name: string) => ({ table_schema, table_name })

function col(
  schema: string,
  table: string,
  ordinal: number,
  name: string,
  type: string,
  extra: { element?: string; notNull?: boolean; default?: string } = {}
) {
  return {
    table_schema: schema,
    table_name: table,
    column_name: name,
    ordinal,
    type_name: type,
    element_type: extra.element ?? null,
    not_null: extra.notNull ?? false,
    default_expr: extra.default ?? null,
  }
}

function con(
  schema: string,
  table: string,
  name: string,
  type: "p" | "f",
  ordinal: number,
  column: string,
  ref?: { schema: string; table: string; column: string; onDelete?: string; onUpdate?: string }
) {
  return {
    table_schema: schema,
    table_name: table,
    constraint_name: name,
    constraint_type: type,
    ordinal,
    column_name: column,
    ref_schema: ref?.schema ?? null,
    ref_table: ref?.table ?? null,
    ref_column: ref?.column ?? null,
    on_delete: ref?.onDelete ?? (type === "p" ? " " : "a"),
    on_update: ref?.onUpdate ?? (type === "p" ? " " : "a"),
  }
}

function idx(
  schema: string,
  table: string,
  name: string,
  ordinal: number,
  column: string,
  flags: { unique?: boolean; primary?: boolean } = {}
) {
  return {
    table_schema: schema,
    table_name: table,
    index_name: name,
    is_unique: flags.unique ?? false,
    is_primary: flags.primary ?? false,
    ordinal,
    column_name: column,
  }
}

const rows: CatalogRows = {
  tables: [
    t("auth", "users"),
    t("public", "orders"),
    t("public", "order_lines"),
    t("public", "users"),
  ],
  columns: [
    col("auth", "users", 1, "id", "uuid", { notNull: true, default: "gen_random_uuid()" }),
    col("auth", "users", 2, "email", "text", { notNull: true }),
    // Dropped or system columns never reach the rows; a gap in ordinals is normal.
    col("auth", "users", 4, "roles", "_text", { element: "text" }),
    col("public", "orders", 1, "tenant_id", "int4", { notNull: true }),
    col("public", "orders", 2, "order_no", "int4", { notNull: true }),
    col("public", "orders", 3, "user_id", "uuid"),
    col("public", "orders", 4, "placed_at", "timestamptz", { default: "now()" }),
    // Out of order on purpose: assembly sorts by ordinal.
    col("public", "order_lines", 3, "line_no", "int2", { notNull: true }),
    col("public", "order_lines", 1, "tenant_id", "int4", { notNull: true }),
    col("public", "order_lines", 2, "order_no", "int4", { notNull: true }),
    col("public", "users", 1, "id", "int8", { notNull: true }),
  ],
  constraints: [
    con("auth", "users", "users_pkey", "p", 1, "id"),
    con("public", "orders", "orders_pkey", "p", 2, "order_no"),
    con("public", "orders", "orders_pkey", "p", 1, "tenant_id"),
    con("public", "orders", "orders_user_id_fkey", "f", 1, "user_id", {
      schema: "auth",
      table: "users",
      column: "id",
      onDelete: "n",
      onUpdate: "c",
    }),
    con("public", "order_lines", "order_lines_order_fkey", "f", 2, "order_no", {
      schema: "public",
      table: "orders",
      column: "order_no",
      onDelete: "c",
    }),
    con("public", "order_lines", "order_lines_order_fkey", "f", 1, "tenant_id", {
      schema: "public",
      table: "orders",
      column: "tenant_id",
      onDelete: "c",
    }),
    con("public", "users", "users_pkey", "p", 1, "id"),
    // Points into a schema that was not introspected: no relation, FK flag stays.
    con("public", "users", "users_audit_fkey", "f", 1, "id", {
      schema: "audit",
      table: "log",
      column: "id",
    }),
  ],
  indexes: [
    idx("auth", "users", "users_pkey", 1, "id", { unique: true, primary: true }),
    idx("auth", "users", "users_email_key", 1, "email", { unique: true }),
    idx("public", "orders", "orders_user_placed_idx", 2, "placed_at"),
    idx("public", "orders", "orders_user_placed_idx", 1, "user_id"),
    idx("public", "orders", "orders_lower_idx", 1, "lower(order_no::text)"),
  ],
}

describe("assembleSnapshot", () => {
  const snapshot = assembleSnapshot(rows)
  const table = (id: string) => {
    const found = snapshot.tables.find((x) => x.id === id)
    if (!found) throw new Error(`no table ${id}`)
    return found
  }

  it("keeps tables with the same name in two schemas apart", () => {
    expect(snapshot.tables.map((x) => x.id)).toEqual([
      "auth.users",
      "public.orders",
      "public.order_lines",
      "public.users",
    ])
    expect(table("auth.users").columns.map((c) => c.name)).toEqual(["id", "email", "roles"])
    expect(table("public.users").columns.map((c) => c.type)).toEqual(["int8"])
    expect(table("auth.users").schema).toBe("auth")
    expect(table("auth.users").name).toBe("users")
  })

  it("maps types, nullability, defaults and key flags", () => {
    expect(table("auth.users").columns).toEqual([
      { name: "id", type: "uuid", nullable: false, isPk: true, isFk: false, default: "gen_random_uuid()" },
      { name: "email", type: "text", nullable: false, isPk: false, isFk: false, default: null },
      { name: "roles", type: "text[]", nullable: true, isPk: false, isFk: false, default: null },
    ])
    const orders = table("public.orders").columns
    expect(orders.filter((c) => c.isPk).map((c) => c.name)).toEqual(["tenant_id", "order_no"])
    expect(orders.find((c) => c.name === "user_id")).toMatchObject({ isFk: true, nullable: true })
    expect(table("public.users").columns[0]).toMatchObject({ isPk: true, isFk: true })
  })

  it("sorts columns by ordinal", () => {
    expect(table("public.order_lines").columns.map((c) => c.name)).toEqual([
      "tenant_id",
      "order_no",
      "line_no",
    ])
  })

  it("builds composite and cross-schema relations with table ids", () => {
    expect(snapshot.relations).toEqual([
      {
        id: "public.order_lines/order_lines_order_fkey",
        name: "order_lines_order_fkey",
        fromTable: "public.order_lines",
        fromColumns: ["tenant_id", "order_no"],
        toTable: "public.orders",
        toColumns: ["tenant_id", "order_no"],
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
      },
      {
        id: "public.orders/orders_user_id_fkey",
        name: "orders_user_id_fkey",
        fromTable: "public.orders",
        fromColumns: ["user_id"],
        toTable: "auth.users",
        toColumns: ["id"],
        onDelete: "SET NULL",
        onUpdate: "CASCADE",
      },
    ])
  })

  it("lists non-primary indexes with column order and uniqueness", () => {
    expect(table("auth.users").indexes).toEqual([
      { name: "users_email_key", columns: ["email"], unique: true },
    ])
    expect(table("public.orders").indexes).toEqual([
      { name: "orders_lower_idx", columns: ["lower(order_no::text)"], unique: false },
      { name: "orders_user_placed_idx", columns: ["user_id", "placed_at"], unique: false },
    ])
    expect(table("public.order_lines").indexes).toEqual([])
  })

  it("is plain JSON", () => {
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot)
  })

  it("accepts text-typed booleans and numbers from other drivers", () => {
    const loose = assembleSnapshot({
      tables: [t("s", "a")],
      columns: [
        { ...col("s", "a", "2" as unknown as number, "b", "text"), not_null: "t" },
        { ...col("s", "a", "1" as unknown as number, "a", "int4"), not_null: "f" },
      ],
      constraints: [],
      indexes: [{ ...idx("s", "a", "a_b", 1, "b"), is_unique: "t", is_primary: "f" }],
    })
    expect(loose.tables[0]?.columns.map((c) => [c.name, c.nullable])).toEqual([
      ["a", true],
      ["b", false],
    ])
    expect(loose.tables[0]?.indexes[0]?.unique).toBe(true)
  })

  it("lists a table only once", () => {
    const twice = assembleSnapshot({ ...rows, tables: [...rows.tables, t("auth", "users")] })
    expect(twice.tables.filter((x) => x.id === "auth.users")).toHaveLength(1)
  })
})

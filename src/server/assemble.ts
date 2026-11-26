import type {
  CascadeRule,
  SchemaColumn,
  SchemaIndex,
  SchemaRelation,
  SchemaSnapshot,
  SchemaTable,
} from "../types"

type RowKey =
  | "table_schema"
  | "table_name"
  | "column_name"
  | "ordinal"
  | "type_name"
  | "element_type"
  | "not_null"
  | "default_expr"
  | "constraint_name"
  | "constraint_type"
  | "ref_schema"
  | "ref_table"
  | "ref_column"
  | "on_delete"
  | "on_update"
  | "index_name"
  | "is_unique"
  | "is_primary"

/** One catalog row as a driver returns it. Unknown keys are ignored. */
export type CatalogRow = { readonly [K in RowKey]?: unknown }
type Row = CatalogRow

/** The four result sets of the catalog queries, as the driver returned them. */
export type CatalogRows = {
  tables: readonly Row[]
  columns: readonly Row[]
  constraints: readonly Row[]
  indexes: readonly Row[]
}

const RULES: Record<string, CascadeRule> = {
  a: "NO ACTION",
  r: "RESTRICT",
  c: "CASCADE",
  n: "SET NULL",
  d: "SET DEFAULT",
}

function str(value: unknown): string {
  return value == null ? "" : String(value)
}

function optStr(value: unknown): string | null {
  return value == null ? null : String(value)
}

function bool(value: unknown): boolean {
  return value === true || value === "t" || value === "true"
}

function num(value: unknown): number {
  return Number(value)
}

function rule(value: unknown): CascadeRule {
  return RULES[str(value)] ?? "NO ACTION"
}

export function tableId(schema: string, name: string): string {
  return `${schema}.${name}`
}

function rowTableId(row: Row): string {
  return tableId(str(row.table_schema), str(row.table_name))
}

/** Groups rows by key, keeping first-seen order of keys. */
function groupBy(rows: readonly Row[], key: (row: Row) => string): Map<string, Row[]> {
  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    const k = key(row)
    const group = groups.get(k)
    if (group) group.push(row)
    else groups.set(k, [row])
  }
  return groups
}

function byOrdinal(a: Row, b: Row): number {
  return num(a.ordinal) - num(b.ordinal)
}

/**
 * Turns raw catalog rows into a snapshot. Pure: no database, no I/O.
 * Relations whose referenced table is not in `tables` (for example an excluded
 * schema) are left out; the column keeps its FK flag.
 */
export function assembleSnapshot(rows: CatalogRows): SchemaSnapshot {
  const tableIds = new Set<string>()
  const tables: SchemaTable[] = []
  const tablesById = new Map<string, SchemaTable>()
  for (const row of rows.tables) {
    const id = rowTableId(row)
    if (tableIds.has(id)) continue
    tableIds.add(id)
    const table: SchemaTable = {
      id,
      schema: str(row.table_schema),
      name: str(row.table_name),
      columns: [],
      indexes: [],
    }
    tables.push(table)
    tablesById.set(id, table)
  }

  const pkColumns = new Map<string, Set<string>>()
  const fkColumns = new Map<string, Set<string>>()
  const relations: SchemaRelation[] = []
  const constraintGroups = groupBy(
    rows.constraints,
    (row) => `${rowTableId(row)}\u0000${str(row.constraint_name)}`
  )
  for (const group of constraintGroups.values()) {
    group.sort(byOrdinal)
    const first = group[0]
    if (!first) continue
    const from = rowTableId(first)
    const columns = group.map((row) => str(row.column_name))
    const target = str(first.constraint_type) === "p" ? pkColumns : fkColumns
    const set = target.get(from) ?? new Set<string>()
    for (const column of columns) set.add(column)
    target.set(from, set)

    if (str(first.constraint_type) !== "f" || first.ref_table == null) continue
    const to = tableId(str(first.ref_schema), str(first.ref_table))
    if (!tableIds.has(from) || !tableIds.has(to)) continue
    const name = str(first.constraint_name)
    relations.push({
      id: `${from}/${name}`,
      name,
      fromTable: from,
      fromColumns: columns,
      toTable: to,
      toColumns: group.map((row) => str(row.ref_column)),
      onDelete: rule(first.on_delete),
      onUpdate: rule(first.on_update),
    })
  }

  const columnGroups = groupBy(rows.columns, rowTableId)
  for (const [id, group] of columnGroups) {
    const table = tablesById.get(id)
    if (!table) continue
    const pks = pkColumns.get(id)
    const fks = fkColumns.get(id)
    group.sort(byOrdinal)
    table.columns = group.map((row): SchemaColumn => {
      const name = str(row.column_name)
      const element = optStr(row.element_type)
      return {
        name,
        type: element ? `${element}[]` : str(row.type_name),
        nullable: !bool(row.not_null),
        isPk: pks?.has(name) ?? false,
        isFk: fks?.has(name) ?? false,
        default: optStr(row.default_expr),
      }
    })
  }

  const indexGroups = groupBy(
    rows.indexes,
    (row) => `${rowTableId(row)}\u0000${str(row.index_name)}`
  )
  for (const group of indexGroups.values()) {
    group.sort(byOrdinal)
    const first = group[0]
    if (!first || bool(first.is_primary)) continue
    const table = tablesById.get(rowTableId(first))
    if (!table) continue
    const index: SchemaIndex = {
      name: str(first.index_name),
      columns: group.map((row) => str(row.column_name)),
      unique: bool(first.is_unique),
    }
    table.indexes.push(index)
  }

  relations.sort((a, b) => compare(a.fromTable, b.fromTable) || compare(a.name, b.name))
  for (const table of tables) table.indexes.sort((a, b) => compare(a.name, b.name))
  return { tables, relations }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

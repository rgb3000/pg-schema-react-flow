/** Foreign key action, as Postgres names it. */
export type CascadeRule =
  | "CASCADE"
  | "SET NULL"
  | "SET DEFAULT"
  | "RESTRICT"
  | "NO ACTION"

export type SchemaColumn = {
  name: string
  /** Short catalog type name: `int4`, `timestamptz`, `varchar`, `text[]`. */
  type: string
  nullable: boolean
  isPk: boolean
  isFk: boolean
  /** Default expression as Postgres prints it, or null. */
  default: string | null
}

/** A non-primary index. Expression parts appear as their SQL text. */
export type SchemaIndex = {
  name: string
  columns: string[]
  unique: boolean
}

export type SchemaTable = {
  /** `schema.name`; unique across the snapshot and used as the node id. */
  id: string
  schema: string
  name: string
  columns: SchemaColumn[]
  indexes: SchemaIndex[]
}

export type SchemaRelation = {
  /** `fromTable/constraintName`; unique across the snapshot. */
  id: string
  /** Constraint name. */
  name: string
  /** Table id of the referencing table. */
  fromTable: string
  fromColumns: string[]
  /** Table id of the referenced table. */
  toTable: string
  toColumns: string[]
  onDelete: CascadeRule
  onUpdate: CascadeRule
}

/** Plain JSON: safe to send through tRPC, server functions or `JSON.stringify`. */
export type SchemaSnapshot = {
  tables: SchemaTable[]
  relations: SchemaRelation[]
}

export type TablePosition = {
  x: number
  y: number
  width?: number | undefined
  height?: number | undefined
}

/** What the diagram reports and accepts back. Keys are table ids. */
export type DiagramLayout = {
  positions: Record<string, TablePosition>
  /** Hex colours (`#rrggbb`) per table id. */
  colors: Record<string, string>
}

/** Every visible or accessible text of the diagram. Pass any subset to override. */
export type SchemaDiagramLabels = {
  columns: string
  indexes: string
  noIndexes: string
  resetLayout: string
  primaryKey: string
  foreignKey: string
  nullable: string
  unique: string
  /** Prefix of the edge badge, followed by the rule: "ON DELETE CASCADE". */
  onDelete: string
  schemas: string
  setTableColor: (table: string) => string
  setColor: (hex: string) => string
  clearColor: string
  colorPalette: string
  toggleSchema: (schema: string) => string
}

export const defaultLabels: SchemaDiagramLabels = {
  columns: "Columns",
  indexes: "Indexes",
  noIndexes: "No secondary indexes",
  resetLayout: "Reset layout",
  primaryKey: "PK",
  foreignKey: "FK",
  nullable: "NULL",
  unique: "UNIQUE",
  onDelete: "ON DELETE",
  schemas: "Schemas",
  setTableColor: (table) => `Set colour of ${table}`,
  setColor: (hex) => `Set colour to ${hex}`,
  clearColor: "Clear",
  colorPalette: "Table colour",
  toggleSchema: (schema) => `Show schema ${schema}`,
}

import { graphlib, layout } from "@dagrejs/dagre"
import type { SchemaRelation, SchemaSnapshot, SchemaTable, TablePosition } from "../types"

// Geometry of a table node; keep in step with styles.css.
export const NODE_WIDTH = 280
const HEADER = 37
const SECTION_LABEL = 22
const ROW = 24
const INDEX_LABEL = 26
const INDEX_ROW = 16
const INDEX_GAP = 4
const BOTTOM = 12 // 10px padding plus the 1px border top and bottom

/** Height of a table node before the browser has measured it. */
export function estimateNodeHeight(table: SchemaTable): number {
  const n = table.indexes.length
  const indexes = n === 0 ? INDEX_ROW : n * INDEX_ROW + (n - 1) * INDEX_GAP
  return HEADER + SECTION_LABEL + table.columns.length * ROW + INDEX_LABEL + indexes + BOTTOM
}

export type Size = { width: number; height: number }
export type Point = { x: number; y: number }

type Block = { width: number; height: number; positions: Map<string, Point> }

const NODE_GAP = 40 // between tables inside a block
const BLOCK_GAP = 80 // between blocks of one schema
const SCHEMA_GAP = 260 // between schemas (room for the group boxes)
const RANK_GAP = 160 // dagre rank separation, leaves room for edge labels

/**
 * Positions (top-left corners) for every table. Each schema is laid out on its
 * own: connected groups of tables go through dagre (left to right, referenced
 * tables on the left), unconnected tables fill a grid, and the blocks are
 * packed in rows towards a wide aspect ratio. The schemas are then packed the
 * same way, so a large database reads as a few clusters, not one long row.
 */
export function computeAutoLayout(
  snapshot: SchemaSnapshot,
  sizes: Record<string, Size | undefined> = {}
): Record<string, Point> {
  const sizeOf = (table: SchemaTable): Size =>
    sizes[table.id] ?? { width: NODE_WIDTH, height: estimateNodeHeight(table) }

  const bySchema = new Map<string, SchemaTable[]>()
  for (const table of snapshot.tables) {
    const list = bySchema.get(table.schema)
    if (list) list.push(table)
    else bySchema.set(table.schema, [table])
  }

  const schemaBlocks: Block[] = []
  for (const tables of bySchema.values()) {
    const ids = new Set(tables.map((t) => t.id))
    const relations = snapshot.relations.filter(
      (r) => r.fromTable !== r.toTable && ids.has(r.fromTable) && ids.has(r.toTable)
    )
    schemaBlocks.push(layoutSchema(tables, relations, sizeOf))
  }

  const packed = pack(schemaBlocks, SCHEMA_GAP)
  const result: Record<string, Point> = {}
  for (const [id, point] of packed.positions) result[id] = point
  return result
}

function layoutSchema(
  tables: SchemaTable[],
  relations: SchemaRelation[],
  sizeOf: (table: SchemaTable) => Size
): Block {
  const components = connectedComponents(tables, relations)
  const blocks: Block[] = []
  const singles: SchemaTable[] = []
  for (const component of components) {
    if (component.length === 1) singles.push(...component)
    else {
      const ids = new Set(component.map((t) => t.id))
      blocks.push(
        dagreBlock(
          component,
          relations.filter((r) => ids.has(r.fromTable)),
          sizeOf
        )
      )
    }
  }
  blocks.sort((a, b) => b.height * b.width - a.height * a.width)
  if (singles.length > 0) blocks.push(gridBlock(singles, sizeOf))
  return pack(blocks, BLOCK_GAP)
}

function connectedComponents(
  tables: SchemaTable[],
  relations: SchemaRelation[]
): SchemaTable[][] {
  const parent = new Map<string, string>(tables.map((t) => [t.id, t.id]))
  const find = (id: string): string => {
    let root = id
    while (parent.get(root) !== root) root = parent.get(root) ?? root
    parent.set(id, root)
    return root
  }
  for (const r of relations) parent.set(find(r.fromTable), find(r.toTable))
  const groups = new Map<string, SchemaTable[]>()
  for (const table of tables) {
    const root = find(table.id)
    const list = groups.get(root)
    if (list) list.push(table)
    else groups.set(root, [table])
  }
  return [...groups.values()]
}

function dagreBlock(
  tables: SchemaTable[],
  relations: SchemaRelation[],
  sizeOf: (table: SchemaTable) => Size
): Block {
  const graph = new graphlib.Graph({ multigraph: true })
  graph.setDefaultEdgeLabel(() => ({}))
  graph.setGraph({ rankdir: "LR", ranksep: RANK_GAP, nodesep: NODE_GAP, marginx: 0, marginy: 0 })
  for (const table of tables) graph.setNode(table.id, sizeOf(table))
  for (const r of relations) graph.setEdge(r.toTable, r.fromTable, {}, r.id)
  layout(graph)

  const positions = new Map<string, Point>()
  for (const table of tables) {
    const node = graph.node(table.id)
    positions.set(table.id, { x: node.x - node.width / 2, y: node.y - node.height / 2 })
  }
  return normalise(positions, tables, sizeOf)
}

function gridBlock(tables: SchemaTable[], sizeOf: (table: SchemaTable) => Size): Block {
  const columns = Math.max(1, Math.ceil(Math.sqrt(tables.length * 1.5)))
  const positions = new Map<string, Point>()
  let y = 0
  for (let start = 0; start < tables.length; start += columns) {
    const row = tables.slice(start, start + columns)
    let x = 0
    let rowHeight = 0
    for (const table of row) {
      const size = sizeOf(table)
      positions.set(table.id, { x, y })
      x += size.width + NODE_GAP
      rowHeight = Math.max(rowHeight, size.height)
    }
    y += rowHeight + NODE_GAP
  }
  return normalise(positions, tables, sizeOf)
}

/** Moves a block's top-left corner to 0,0 and measures it. */
function normalise(
  positions: Map<string, Point>,
  tables: SchemaTable[],
  sizeOf: (table: SchemaTable) => Size
): Block {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const table of tables) {
    const p = positions.get(table.id)
    if (!p) continue
    const s = sizeOf(table)
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x + s.width)
    maxY = Math.max(maxY, p.y + s.height)
  }
  if (minX === Infinity) return { width: 0, height: 0, positions: new Map() }
  const moved = new Map<string, Point>()
  for (const [id, p] of positions) moved.set(id, { x: p.x - minX, y: p.y - minY })
  return { width: maxX - minX, height: maxY - minY, positions: moved }
}

/**
 * Shelf packing: blocks left to right in rows, a new row once the row is wider
 * than the target width (chosen for roughly a 16:10 overall shape).
 */
function pack(blocks: Block[], gap: number): Block {
  if (blocks.length === 1 && blocks[0]) return blocks[0]
  const area = blocks.reduce((sum, b) => sum + (b.width + gap) * (b.height + gap), 0)
  const widest = blocks.reduce((max, b) => Math.max(max, b.width), 0)
  const target = Math.max(widest, Math.sqrt(area * 1.6))

  const positions = new Map<string, Point>()
  let x = 0
  let y = 0
  let rowHeight = 0
  let width = 0
  for (const block of blocks) {
    if (x > 0 && x + block.width > target) {
      y += rowHeight + gap
      x = 0
      rowHeight = 0
    }
    for (const [id, p] of block.positions) positions.set(id, { x: p.x + x, y: p.y + y })
    width = Math.max(width, x + block.width)
    rowHeight = Math.max(rowHeight, block.height)
    x += block.width + gap
  }
  return { width, height: y + rowHeight, positions }
}

const MISSING_GAP = 160

/**
 * Saved positions plus a position for every table that has none: on first use
 * the whole auto layout, later (new tables after a migration) the new tables
 * laid out on their own and placed below what is already there.
 */
export function mergeLayout(
  snapshot: SchemaSnapshot,
  saved: Record<string, TablePosition | undefined>
): Record<string, Point> {
  const known = snapshot.tables.filter((t) => saved[t.id])
  if (known.length === 0) return computeAutoLayout(snapshot)

  const result: Record<string, Point> = {}
  let minX = Infinity
  let maxY = -Infinity
  for (const table of known) {
    const p = saved[table.id]
    if (!p) continue
    result[table.id] = { x: p.x, y: p.y }
    minX = Math.min(minX, p.x)
    maxY = Math.max(maxY, p.y + (p.height ?? estimateNodeHeight(table)))
  }

  const missing = snapshot.tables.filter((t) => !saved[t.id])
  if (missing.length === 0) return result
  const ids = new Set(missing.map((t) => t.id))
  const fresh = computeAutoLayout({
    tables: missing,
    relations: snapshot.relations.filter((r) => ids.has(r.fromTable) && ids.has(r.toTable)),
  })
  for (const [id, p] of Object.entries(fresh)) {
    result[id] = { x: p.x + minX, y: p.y + maxY + MISSING_GAP }
  }
  return result
}

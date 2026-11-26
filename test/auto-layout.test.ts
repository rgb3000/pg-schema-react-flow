import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  computeAutoLayout,
  estimateNodeHeight,
  mergeLayout,
  NODE_WIDTH,
  type Point,
} from "../src/layout/auto-layout"
import type { SchemaSnapshot } from "../src/types"

// Written by the database test from test/fixtures/*.sql.
const load = (name: string): SchemaSnapshot =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as SchemaSnapshot

const small = load("small.json")
const large = load("large.json")

type Rect = { id: string; x: number; y: number; w: number; h: number }

function rects(snapshot: SchemaSnapshot, positions: Record<string, Point>): Rect[] {
  return snapshot.tables.map((table) => {
    const p = positions[table.id]
    if (!p) throw new Error(`no position for ${table.id}`)
    return { id: table.id, x: p.x, y: p.y, w: NODE_WIDTH, h: estimateNodeHeight(table) }
  })
}

function overlaps(list: Rect[]): string[] {
  const found: string[] = []
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]
      const b = list[j]
      if (!a || !b) continue
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
        found.push(`${a.id} / ${b.id}`)
      }
    }
  }
  return found
}

describe("computeAutoLayout", () => {
  it("positions every table of both fixtures without overlaps", () => {
    for (const snapshot of [small, large]) {
      const positions = computeAutoLayout(snapshot)
      expect(Object.keys(positions).sort()).toEqual(snapshot.tables.map((t) => t.id).sort())
      expect(overlaps(rects(snapshot, positions))).toEqual([])
    }
  })

  it("keeps the large fixture compact: not one long row or column", () => {
    const list = rects(large, computeAutoLayout(large))
    const width = Math.max(...list.map((r) => r.x + r.w)) - Math.min(...list.map((r) => r.x))
    const height = Math.max(...list.map((r) => r.y + r.h)) - Math.min(...list.map((r) => r.y))
    const ratio = width / height
    expect(ratio).toBeGreaterThan(0.5)
    expect(ratio).toBeLessThan(4)
  })

  it("keeps each schema together in its own region", () => {
    const list = rects(large, computeAutoLayout(large))
    const schemaOf = new Map(large.tables.map((t) => [t.id, t.schema]))
    const boxes = new Map<string, Rect>()
    for (const r of list) {
      const schema = schemaOf.get(r.id) ?? ""
      const box = boxes.get(schema)
      if (!box) boxes.set(schema, { ...r, id: schema })
      else {
        const x2 = Math.max(box.x + box.w, r.x + r.w)
        const y2 = Math.max(box.y + box.h, r.y + r.h)
        box.x = Math.min(box.x, r.x)
        box.y = Math.min(box.y, r.y)
        box.w = x2 - box.x
        box.h = y2 - box.y
      }
    }
    expect(boxes.size).toBe(6)
    expect(overlaps([...boxes.values()])).toEqual([])
  })

  it("uses measured sizes when given", () => {
    const first = small.tables[0]
    if (!first) throw new Error("empty fixture")
    const tall = computeAutoLayout(small, { [first.id]: { width: NODE_WIDTH, height: 2000 } })
    const list = rects(small, tall).map((r) => (r.id === first.id ? { ...r, h: 2000 } : r))
    expect(overlaps(list)).toEqual([])
  })

  it("is deterministic", () => {
    expect(computeAutoLayout(large)).toEqual(computeAutoLayout(large))
  })
})

describe("mergeLayout", () => {
  it("lays out everything when nothing is saved", () => {
    expect(mergeLayout(small, {})).toEqual(computeAutoLayout(small))
  })

  it("keeps saved positions and places new tables below them", () => {
    const [kept, ...rest] = small.tables
    if (!kept) throw new Error("empty fixture")
    const merged = mergeLayout(small, { [kept.id]: { x: 500, y: 300, height: 100 } })
    expect(merged[kept.id]).toEqual({ x: 500, y: 300 })
    for (const table of rest) {
      expect(merged[table.id]?.y).toBeGreaterThanOrEqual(400)
    }
    expect(overlaps(rects(small, merged).filter((r) => r.id !== kept.id))).toEqual([])
  })

  it("ignores positions of tables that no longer exist", () => {
    const merged = mergeLayout(small, { "public.gone": { x: 0, y: 0 } })
    expect(merged).toEqual(computeAutoLayout(small))
  })
})

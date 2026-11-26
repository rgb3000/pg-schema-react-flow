import type { DiagramLayout, TablePosition } from "./types"

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

function isSize(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0
}

/**
 * Turns anything (a stored JSON value, a request body) into a valid
 * `DiagramLayout`. Invalid entries are dropped rather than rejected, so an old
 * or partly broken stored layout still restores what it can. Never throws.
 */
export function parseDiagramLayout(input: unknown): DiagramLayout {
  const layout: DiagramLayout = { positions: {}, colors: {} }
  if (!isRecord(input)) return layout

  if (isRecord(input["positions"])) {
    for (const [id, raw] of Object.entries(input["positions"])) {
      if (!isRecord(raw) || !isFiniteNumber(raw["x"]) || !isFiniteNumber(raw["y"])) continue
      const position: TablePosition = { x: raw["x"], y: raw["y"] }
      if (isSize(raw["width"])) position.width = raw["width"]
      if (isSize(raw["height"])) position.height = raw["height"]
      layout.positions[id] = position
    }
  }

  if (isRecord(input["colors"])) {
    for (const [id, raw] of Object.entries(input["colors"])) {
      if (typeof raw === "string" && HEX_COLOR.test(raw)) layout.colors[id] = raw
    }
  }

  return layout
}

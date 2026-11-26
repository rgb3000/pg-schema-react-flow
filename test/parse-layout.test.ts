import { describe, expect, it } from "vitest"
import { parseDiagramLayout } from "../src/index"

describe("parseDiagramLayout", () => {
  it("returns an empty layout for anything that is not an object", () => {
    for (const input of [undefined, null, 1, "x", [], true]) {
      expect(parseDiagramLayout(input)).toEqual({ positions: {}, colors: {} })
    }
  })

  it("keeps valid positions and colours", () => {
    const layout = {
      positions: {
        "public.a": { x: 1, y: -2 },
        "public.b": { x: 0, y: 0, width: 300, height: 220 },
      },
      colors: { "public.a": "#3b82f6", "public.b": "#FFF" },
    }
    expect(parseDiagramLayout(layout)).toEqual(layout)
  })

  it("drops invalid entries and fields but keeps the rest", () => {
    expect(
      parseDiagramLayout({
        positions: {
          ok: { x: 1, y: 2, width: -5, height: "big", extra: 1 },
          noY: { x: 1 },
          nan: { x: Number.NaN, y: 1 },
          inf: { x: 1, y: Number.POSITIVE_INFINITY },
          str: { x: "1", y: "2" },
          nil: null,
        },
        colors: {
          ok: "#abcdef",
          name: "red",
          css: "url(javascript:alert(1))",
          short: "#12",
          num: 5,
        },
      })
    ).toEqual({ positions: { ok: { x: 1, y: 2 } }, colors: { ok: "#abcdef" } })
  })

  it("accepts a layout missing one of its halves", () => {
    expect(parseDiagramLayout({ colors: { a: "#000000" } })).toEqual({
      positions: {},
      colors: { a: "#000000" },
    })
    expect(parseDiagramLayout({ positions: [], colors: "x" })).toEqual({ positions: {}, colors: {} })
  })

  it("round-trips through JSON", () => {
    const layout = { positions: { a: { x: 10, y: 20, width: 280 } }, colors: { a: "#ef4444" } }
    expect(parseDiagramLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout)
  })
})

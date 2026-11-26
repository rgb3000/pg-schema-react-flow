import { useCallback, useState } from "react"
import { parseDiagramLayout } from "../parse-layout"
import type { DiagramLayout } from "../types"

function readLayout(key: string): DiagramLayout | undefined {
  if (typeof window === "undefined") return undefined
  try {
    const raw = window.localStorage.getItem(key)
    return raw == null ? undefined : parseDiagramLayout(JSON.parse(raw))
  } catch {
    return undefined
  }
}

/**
 * Keeps the layout in this browser's localStorage under `key`. Spread the
 * result into `<SchemaDiagram>`. Safe under SSR: the server sees no layout and
 * the diagram only draws after mount, when the stored value has been read.
 */
export function useLocalStorageLayout(key: string): {
  layout: DiagramLayout | undefined
  onLayoutChange: (layout: DiagramLayout) => void
} {
  const [layout] = useState(() => readLayout(key))
  const onLayoutChange = useCallback(
    (next: DiagramLayout) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(next))
      } catch {
        // Storage full or blocked: the layout just is not remembered.
      }
    },
    [key]
  )
  return { layout, onLayoutChange }
}

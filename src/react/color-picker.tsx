import { useEffect, useRef, useState } from "react"
import type { SchemaDiagramLabels } from "./labels"

export const TABLE_COLOR_PALETTE = [
  "#ef4444",
  "#f97316",
  "#f59e0b",
  "#22c55e",
  "#14b8a6",
  "#3b82f6",
  "#6366f1",
  "#a855f7",
  "#ec4899",
  "#64748b",
] as const

/** Swatch button plus a small palette popover (outside click and Escape close it). */
export function ColorPicker({
  tableName,
  color,
  labels,
  onChange,
}: {
  tableName: string
  color: string | undefined
  labels: SchemaDiagramLabels
  onChange: (color: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    panelRef.current?.querySelector<HTMLButtonElement>("button")?.focus()
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown, true)
    }
  }, [open])

  const choose = (next: string | null) => {
    onChange(next)
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div className="psd-picker nodrag nowheel" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="psd-swatch psd-swatch-trigger"
        aria-label={labels.setTableColor(tableName)}
        aria-haspopup="dialog"
        aria-expanded={open}
        style={color ? { backgroundColor: color } : undefined}
        onClick={() => setOpen((v) => !v)}
      />
      {open && (
        <div
          ref={panelRef}
          className="psd-popover"
          role="dialog"
          aria-label={labels.colorPalette}
        >
          <div className="psd-palette">
            {TABLE_COLOR_PALETTE.map((hex) => (
              <button
                key={hex}
                type="button"
                className="psd-swatch psd-swatch-option"
                aria-label={labels.setColor(hex)}
                aria-pressed={color === hex}
                style={{ backgroundColor: hex }}
                onClick={() => choose(hex)}
              />
            ))}
          </div>
          <button type="button" className="psd-link-button" onClick={() => choose(null)}>
            {labels.clearColor}
          </button>
        </div>
      )}
    </div>
  )
}

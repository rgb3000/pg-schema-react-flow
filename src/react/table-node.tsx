import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react"
import { memo, useEffect, useRef, useState, type CSSProperties } from "react"
import type { SchemaTable } from "../types"
import { ColorPicker } from "./color-picker"
import type { SchemaDiagramLabels } from "./labels"

export const MIN_NODE_WIDTH = 220

export type TableNodeData = {
  table: SchemaTable
  /** Columns an edge attaches to; they get visible handles. */
  relationColumns: ReadonlySet<string>
  color: string | undefined
  showSchema: boolean
  labels: SchemaDiagramLabels
  onColorChange: (tableId: string, color: string | null) => void
}

export type TableNodeType = Node<TableNodeData, "table">

export type HandleSide = "l" | "r"

export function handleId(column: string, side: HandleSide, kind: "source" | "target"): string {
  return `${side}-${kind}-${column}`
}

function ColumnHandles({ column, active }: { column: string; active: boolean }) {
  const className = active ? "psd-handle" : "psd-handle psd-handle-idle"
  return (
    <>
      <Handle type="target" position={Position.Left} id={handleId(column, "l", "target")} className={className} isConnectable={false} />
      <Handle type="source" position={Position.Left} id={handleId(column, "l", "source")} className={className} isConnectable={false} />
      <Handle type="target" position={Position.Right} id={handleId(column, "r", "target")} className={className} isConnectable={false} />
      <Handle type="source" position={Position.Right} id={handleId(column, "r", "source")} className={className} isConnectable={false} />
    </>
  )
}

function TableNodeView({ data, selected }: NodeProps<TableNodeType>) {
  const { table, relationColumns, color, labels, showSchema, onColorChange } = data
  const contentRef = useRef<HTMLDivElement>(null)
  const [contentHeight, setContentHeight] = useState(120)

  // The node may be resized taller than its content, never shorter.
  useEffect(() => {
    const element = contentRef.current
    if (!element || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => setContentHeight(element.offsetHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const style = color
    ? ({ "--psd-node-tint": color } as CSSProperties)
    : undefined

  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={MIN_NODE_WIDTH}
        minHeight={contentHeight + 2}
        lineClassName="psd-resize-line"
        handleClassName="psd-resize-handle"
      />
      <div className={color ? "psd-node psd-node-tinted" : "psd-node"} style={style}>
        <div ref={contentRef}>
          <div className="psd-node-header">
            <div className="psd-node-title" title={table.id}>
              {showSchema && <span className="psd-node-schema">{table.schema}</span>}
              <span className="psd-node-name">{table.name}</span>
            </div>
            <ColorPicker
              tableName={table.id}
              color={color}
              labels={labels}
              onChange={(next) => onColorChange(table.id, next)}
            />
          </div>

          <div className="psd-section-label">{labels.columns}</div>
          <div className="psd-columns">
            {table.columns.map((col) => (
              <div key={col.name} className="psd-column" title={col.default ? `${col.name} DEFAULT ${col.default}` : undefined}>
                <ColumnHandles column={col.name} active={relationColumns.has(col.name)} />
                <div className="psd-column-main">
                  <span className={col.isPk ? "psd-column-name psd-column-pk" : "psd-column-name"}>
                    {col.name}
                  </span>
                  {col.isPk && <span className="psd-badge psd-badge-primary">{labels.primaryKey}</span>}
                  {col.isFk && <span className="psd-badge psd-badge-warning">{labels.foreignKey}</span>}
                </div>
                <div className="psd-column-meta">
                  {col.nullable && <span className="psd-badge psd-badge-outline">{labels.nullable}</span>}
                  <span className="psd-column-type">{col.type}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="psd-section-label psd-section-label-indexes">{labels.indexes}</div>
          <div className="psd-indexes">
            {table.indexes.length === 0 ? (
              <div className="psd-empty">{labels.noIndexes}</div>
            ) : (
              table.indexes.map((idx) => (
                <span key={idx.name} className="psd-badge psd-badge-solid" title={idx.name}>
                  {idx.unique && <span className="psd-badge-tag">{labels.unique}</span>}
                  <span className="psd-mono">{idx.columns.join(", ")}</span>
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  )
}

export const TableNode = memo(TableNodeView)

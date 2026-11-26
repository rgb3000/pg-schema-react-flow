import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react"
import type { CascadeRule } from "../types"

export type RelationEdgeData = {
  onDelete: CascadeRule
  onUpdate: CascadeRule
  label: string
}

export type RelationEdgeType = Edge<RelationEdgeData, "relation">

const RULE_CLASS: Record<CascadeRule, string> = {
  CASCADE: "psd-badge-destructive",
  "SET NULL": "psd-badge-warning",
  "SET DEFAULT": "psd-badge-warning",
  RESTRICT: "psd-badge-secondary",
  "NO ACTION": "psd-badge-outline",
}

export function RelationEdge(props: EdgeProps<RelationEdgeType>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd, style } = props
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  })
  const onDelete = data?.onDelete ?? "NO ACTION"

  return (
    <>
      <BaseEdge id={id} path={path} {...(markerEnd && { markerEnd })} {...(style && { style })} />
      {onDelete !== "NO ACTION" && (
        <EdgeLabelRenderer>
          <div
            className="psd-edge-label nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            <span className={`psd-badge ${RULE_CLASS[onDelete]}`}>
              {data?.label} {onDelete}
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

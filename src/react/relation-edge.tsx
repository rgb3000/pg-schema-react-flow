import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useStore,
  type Edge,
  type EdgeProps,
  type ReactFlowState,
} from "@xyflow/react"

/** Below this zoom the badges are unreadable and only clutter the picture. */
const LABEL_MIN_ZOOM = 0.45
const labelsReadable = (state: ReactFlowState) => state.transform[2] >= LABEL_MIN_ZOOM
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

/** A loop out of the right side for a table that references itself. */
function selfLoop(sx: number, sy: number, tx: number, ty: number): [string, number, number] {
  const reach = 48 + Math.abs(ty - sy) * 0.3
  const x = Math.max(sx, tx) + reach
  const path = `M ${sx} ${sy} C ${x} ${sy}, ${x} ${ty}, ${tx} ${ty}`
  // The curve's rightmost point is three quarters of the way out.
  return [path, Math.max(sx, tx) + reach * 0.75 + 6, (sy + ty) / 2]
}

export function RelationEdge(props: EdgeProps<RelationEdgeType>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd, style } = props
  const selfReference = props.source === props.target
  const [path, labelX, labelY] =
    selfReference
      ? selfLoop(sourceX, sourceY, targetX, targetY)
      : getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
  const onDelete = data?.onDelete ?? "NO ACTION"
  const showLabel = useStore(labelsReadable)

  return (
    <>
      <BaseEdge id={id} path={path} {...(markerEnd && { markerEnd })} {...(style && { style })} />
      {showLabel && onDelete !== "NO ACTION" && (
        <EdgeLabelRenderer>
          <div
            className="psd-edge-label nodrag nopan"
            style={{
              // A self loop's badge starts right of the loop instead of sitting on it.
              transform: `translate(${selfReference ? "0" : "-50%"}, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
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

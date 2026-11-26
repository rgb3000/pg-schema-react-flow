import {
  Background,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  useStore,
  ViewportPortal,
  type Node,
  type FitViewOptions,
  type NodeChange,
  type ReactFlowState,
} from "@xyflow/react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react"
import { computeAutoLayout, mergeLayout, NODE_WIDTH, type Size } from "../layout/auto-layout"
import type { DiagramLayout, SchemaSnapshot, TablePosition } from "../types"
import { defaultLabels, type SchemaDiagramLabels } from "./labels"
import { RelationEdge, type RelationEdgeType } from "./relation-edge"
import { handleId, TableNode, type HandleSide, type TableNodeData, type TableNodeType } from "./table-node"

export type SchemaDiagramProps = {
  snapshot: SchemaSnapshot
  /** Initial layout. Read once on mount; the diagram is uncontrolled after that. */
  layout?: DiagramLayout | undefined
  /** Called (debounced) with the full layout after drag, resize, colour change and reset. */
  onLayoutChange?: ((layout: DiagramLayout) => void) | undefined
  labels?: Partial<SchemaDiagramLabels> | undefined
  className?: string | undefined
  style?: CSSProperties | undefined
}

const nodeTypes = { table: TableNode }
const edgeTypes = { relation: RelationEdge }
const SAVE_DELAY = 500
const EMPTY_LAYOUT: DiagramLayout = { positions: {}, colors: {} }
// Pixel padding per side (React Flow 12.5+): the top leaves room for the panels.
const FIT_VIEW: FitViewOptions = {
  padding: { top: "64px", right: "32px", bottom: "32px", left: "32px" },
}

const subscribeNothing = () => () => {}

/** Interactive schema diagram. Renders an empty frame on the server and draws after mount. */
export function SchemaDiagram({ className, style, ...props }: SchemaDiagramProps) {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false)
  return (
    <div className={className ? `psd-root ${className}` : "psd-root"} style={style}>
      {mounted && (
        <ReactFlowProvider>
          <DiagramCanvas {...props} />
        </ReactFlowProvider>
      )}
    </div>
  )
}

type CanvasProps = Omit<SchemaDiagramProps, "className" | "style">

function DiagramCanvas({ snapshot, layout, onLayoutChange, labels: labelOverrides }: CanvasProps) {
  const labels = useMemo(() => ({ ...defaultLabels, ...labelOverrides }), [labelOverrides])
  const { fitView } = useReactFlow()
  const [initialLayout] = useState(() => layout ?? EMPTY_LAYOUT)
  const [colors, setColors] = useState<Record<string, string>>(() => ({ ...initialLayout.colors }))
  const [hiddenSchemas, setHiddenSchemas] = useState<readonly string[]>([])

  const schemas = useMemo(() => [...new Set(snapshot.tables.map((t) => t.schema))], [snapshot])
  const showSchema = schemas.length > 1

  const relationColumns = useMemo(() => {
    const map = new Map<string, Set<string>>()
    const add = (table: string, column: string | undefined) => {
      if (column === undefined) return
      const set = map.get(table) ?? new Set<string>()
      set.add(column)
      map.set(table, set)
    }
    for (const rel of snapshot.relations) {
      add(rel.fromTable, rel.fromColumns[0])
      add(rel.toTable, rel.toColumns[0])
    }
    return map
  }, [snapshot])

  // Latest values for the debounced report and the stable callbacks.
  const colorsRef = useRef(colors)
  const onLayoutChangeRef = useRef(onLayoutChange)
  useLayoutEffect(() => {
    colorsRef.current = colors
    onLayoutChangeRef.current = onLayoutChange
  })

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nodesRef = useRef<TableNodeType[]>([])

  const report = useCallback(() => {
    saveTimer.current = null
    const positions: Record<string, TablePosition> = {}
    for (const node of nodesRef.current) {
      const position: TablePosition = {
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
      }
      if (node.width != null) position.width = Math.round(node.width)
      if (node.height != null) position.height = Math.round(node.height)
      positions[node.id] = position
    }
    onLayoutChangeRef.current?.({ positions, colors: { ...colorsRef.current } })
  }, [])

  const scheduleReport = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(report, SAVE_DELAY)
  }, [report])

  // Send a pending change instead of dropping it when the diagram unmounts.
  useEffect(
    () => () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current)
        report()
      }
    },
    [report]
  )

  const setColor = useCallback(
    (tableId: string, color: string | null) => {
      setColors((current) => {
        const next = { ...current }
        if (color) next[tableId] = color
        else delete next[tableId]
        colorsRef.current = next
        return next
      })
      scheduleReport()
    },
    [scheduleReport]
  )

  const buildNodes = useCallback(
    (
      positions: Record<string, TablePosition>,
      hidden: readonly string[],
      tableColors: Record<string, string>
    ): TableNodeType[] => {
      const resolved = mergeLayout(snapshot, positions)
      return snapshot.tables.map((table) => {
        const saved = positions[table.id]
        const data: TableNodeData = {
          table,
          relationColumns: relationColumns.get(table.id) ?? new Set<string>(),
          color: tableColors[table.id],
          showSchema,
          labels,
          onColorChange: setColor,
        }
        return {
          id: table.id,
          type: "table",
          position: resolved[table.id] ?? { x: 0, y: 0 },
          width: saved?.width ?? NODE_WIDTH,
          ...(saved?.height != null && { height: saved.height }),
          hidden: hidden.includes(table.schema),
          data,
        }
      })
    },
    [snapshot, relationColumns, showSchema, labels, setColor]
  )

  const [initialNodes] = useState(() =>
    buildNodes(initialLayout.positions, [], initialLayout.colors)
  )
  const [nodes, setNodes, onNodesChange] = useNodesState<TableNodeType>(initialNodes)
  useLayoutEffect(() => {
    nodesRef.current = nodes
  }, [nodes])

  // A new snapshot (refetch, migration): keep where tables are, place new ones.
  const builtFor = useRef({ buildNodes })
  useEffect(() => {
    if (builtFor.current.buildNodes === buildNodes) return
    builtFor.current = { buildNodes }
    const current: Record<string, TablePosition> = {}
    for (const node of nodesRef.current) {
      current[node.id] = {
        ...node.position,
        ...(node.width != null && { width: node.width }),
        ...(node.height != null && { height: node.height }),
      }
    }
    setNodes(buildNodes(current, hiddenSchemas, colorsRef.current))
  }, [buildNodes, hiddenSchemas, setNodes])

  // Colour lives outside node state; copy it in so the swatch and tint follow.
  useEffect(() => {
    setNodes((current) =>
      current.map((n) =>
        n.data.color === colors[n.id] ? n : { ...n, data: { ...n.data, color: colors[n.id] } }
      )
    )
  }, [colors, setNodes])

  const handleNodesChange = useCallback(
    (changes: NodeChange<TableNodeType>[]) => {
      onNodesChange(changes)
      const settled = changes.some(
        (c) =>
          (c.type === "position" && c.dragging === false) ||
          (c.type === "dimensions" && c.resizing === false)
      )
      if (settled) scheduleReport()
    },
    [onNodesChange, scheduleReport]
  )

  const toggleSchema = useCallback(
    (schema: string) => {
      const next = hiddenSchemas.includes(schema)
        ? hiddenSchemas.filter((s) => s !== schema)
        : [...hiddenSchemas, schema]
      setHiddenSchemas(next)
      setNodes((current) =>
        current.map((n) => {
          const hidden = next.includes(n.data.table.schema)
          return n.hidden === hidden ? n : { ...n, hidden }
        })
      )
      // Wait for the nodes to render before framing them.
      requestAnimationFrame(() => void fitView({ ...FIT_VIEW, duration: 200 }))
    },
    [hiddenSchemas, setNodes, fitView]
  )

  const handleReset = useCallback(() => {
    const sizes: Record<string, Size> = {}
    for (const node of nodesRef.current) {
      const height = node.height == null ? node.measured?.height : undefined
      if (height) sizes[node.id] = { width: NODE_WIDTH, height }
    }
    const fresh = computeAutoLayout(snapshot, sizes)
    setNodes((current) => {
      const next = current.map(({ height: _height, ...n }) => ({
        ...n,
        position: fresh[n.id] ?? n.position,
        width: NODE_WIDTH,
      }))
      nodesRef.current = next
      return next
    })
    scheduleReport()
    requestAnimationFrame(() => void fitView({ ...FIT_VIEW, duration: 200 }))
  }, [snapshot, setNodes, scheduleReport, fitView])

  const edges = useMemo<RelationEdgeType[]>(() => {
    const byId = new Map<string, Node>(nodes.map((n) => [n.id, n]))
    return snapshot.relations.flatMap((rel): RelationEdgeType[] => {
      const source = byId.get(rel.fromTable)
      const target = byId.get(rel.toTable)
      const fromColumn = rel.fromColumns[0]
      const toColumn = rel.toColumns[0]
      if (!source || !target || fromColumn === undefined || toColumn === undefined) return []
      const [sourceSide, targetSide] = pickSides(source, target)
      const stroke = colors[rel.fromTable] ?? colors[rel.toTable]
      return [
        {
          id: rel.id,
          type: "relation",
          source: rel.fromTable,
          sourceHandle: handleId(fromColumn, sourceSide, "source"),
          target: rel.toTable,
          targetHandle: handleId(toColumn, targetSide, "target"),
          hidden: Boolean(source.hidden || target.hidden),
          data: { onDelete: rel.onDelete, onUpdate: rel.onUpdate, label: labels.onDelete },
          ...(stroke && { style: { stroke } }),
        },
      ]
    })
  }, [nodes, snapshot, colors, labels])

  const minimapColor = useCallback(
    (node: Node) => colors[node.id] ?? "var(--psd-minimap-node)",
    [colors]
  )

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={handleNodesChange}
      nodesDraggable
      nodesConnectable={false}
      edgesFocusable={false}
      fitView
      fitViewOptions={FIT_VIEW}
      minZoom={0.05}
      maxZoom={2}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={20} size={1} />
      {showSchema && <SchemaGroups nodes={nodes} />}
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeColor={minimapColor} nodeBorderRadius={4} />
      {showSchema && (
        <Panel position="top-left" className="psd-panel psd-schema-filter">
          <span className="psd-panel-label">{labels.schemas}</span>
          {schemas.map((schema) => {
            const visible = !hiddenSchemas.includes(schema)
            const count = snapshot.tables.filter((t) => t.schema === schema).length
            return (
              <button
                key={schema}
                type="button"
                className="psd-chip"
                aria-pressed={visible}
                aria-label={labels.toggleSchema(schema)}
                onClick={() => toggleSchema(schema)}
              >
                {schema}
                <span className="psd-chip-count">{count}</span>
              </button>
            )
          })}
        </Panel>
      )}
      <Panel position="top-right" className="psd-panel-plain">
        <button type="button" className="psd-button" onClick={handleReset}>
          <RefreshIcon />
          {labels.resetLayout}
        </button>
      </Panel>
    </ReactFlow>
  )
}

const GROUP_PAD = 28
const GROUP_LABEL = 30
const zoomOf = (state: ReactFlowState) => state.transform[2]

/** A faint labelled box behind the tables of each schema; it follows drags. */
function SchemaGroups({ nodes }: { nodes: TableNodeType[] }) {
  // The label keeps a readable size on screen when zoomed far out.
  const zoom = useStore(zoomOf)
  const labelSize = Math.min(64, Math.max(15, 13 / zoom))
  const boxes = new Map<string, { x1: number; y1: number; x2: number; y2: number }>()
  for (const node of nodes) {
    if (node.hidden) continue
    const width = node.measured?.width ?? node.width ?? NODE_WIDTH
    const height = node.measured?.height ?? node.height ?? 0
    const { x, y } = node.position
    const schema = node.data.table.schema
    const box = boxes.get(schema)
    if (!box) boxes.set(schema, { x1: x, y1: y, x2: x + width, y2: y + height })
    else {
      box.x1 = Math.min(box.x1, x)
      box.y1 = Math.min(box.y1, y)
      box.x2 = Math.max(box.x2, x + width)
      box.y2 = Math.max(box.y2, y + height)
    }
  }
  return (
    <ViewportPortal>
      {[...boxes].map(([schema, box]) => (
        <div
          key={schema}
          className="psd-group"
          style={{
            transform: `translate(${box.x1 - GROUP_PAD}px, ${box.y1 - GROUP_PAD - GROUP_LABEL}px)`,
            width: box.x2 - box.x1 + GROUP_PAD * 2,
            height: box.y2 - box.y1 + GROUP_PAD * 2 + GROUP_LABEL,
          }}
        >
          <span className="psd-group-label" style={{ fontSize: labelSize }}>
            {schema}
          </span>
        </div>
      ))}
    </ViewportPortal>
  )
}

/**
 * Which side of each table an edge leaves and enters: facing sides when the
 * tables sit next to each other, the right side of both when they overlap
 * horizontally (stacked tables, self references).
 */
function pickSides(source: Node, target: Node): [HandleSide, HandleSide] {
  const sourceWidth = source.measured?.width ?? source.width ?? NODE_WIDTH
  const targetWidth = target.measured?.width ?? target.width ?? NODE_WIDTH
  if (source.position.x + sourceWidth + 40 <= target.position.x) return ["r", "l"]
  if (target.position.x + targetWidth + 40 <= source.position.x) return ["l", "r"]
  return ["r", "r"]
}

// lucide "refresh-cw" (ISC licence), inlined.
function RefreshIcon() {
  return (
    <svg
      className="psd-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
    </svg>
  )
}

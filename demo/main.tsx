import { StrictMode, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import type { SchemaSnapshot } from "../src/index"
import { SchemaDiagram, useLocalStorageLayout } from "../src/react/index"
import "../src/styles.css"
import "./demo.css"
import large from "../test/fixtures/large.json"
import small from "../test/fixtures/small.json"

const fixtures = { small, large } as Record<string, SchemaSnapshot>
type FixtureName = "small" | "large"

const params = new URLSearchParams(window.location.search)

function Diagram({ fixture }: { fixture: FixtureName }) {
  const layout = useLocalStorageLayout(`pg-schema-react-flow-demo:${fixture}`)
  const snapshot = fixtures[fixture]
  if (!snapshot) return null
  return <SchemaDiagram snapshot={snapshot} {...layout} className="demo-diagram" />
}

function App() {
  const [fixture, setFixture] = useState<FixtureName>(
    params.get("fixture") === "large" ? "large" : "small"
  )
  const [dark, setDark] = useState(params.get("theme") === "dark")
  const [shadcn, setShadcn] = useState(params.get("vars") !== "none")

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark)
    document.documentElement.classList.toggle("light", !dark)
    document.documentElement.classList.toggle("shadcn", shadcn)
  }, [dark, shadcn])

  return (
    <div className="demo">
      <div className="demo-bar">
        <h1>pg-schema-react-flow</h1>
        <label>
          Fixture
          <select value={fixture} onChange={(e) => setFixture(e.target.value as FixtureName)}>
            <option value="small">small (8 tables, 1 schema)</option>
            <option value="large">large (90 tables, 6 schemas)</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} />
          Dark
        </label>
        <label>
          <input type="checkbox" checked={shadcn} onChange={(e) => setShadcn(e.target.checked)} />
          shadcn variables
        </label>
        <button
          type="button"
          onClick={() => {
            window.localStorage.removeItem(`pg-schema-react-flow-demo:${fixture}`)
            window.location.reload()
          }}
        >
          Forget saved layout
        </button>
      </div>
      <Diagram key={fixture} fixture={fixture} />
    </div>
  )
}

const root = document.getElementById("root")
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}

# pg-schema-react-flow

An interactive diagram of a Postgres schema for React apps: tables as nodes, foreign keys as
edges, built on [React Flow](https://reactflow.dev). Drag, resize and colour tables, filter
schemas, and keep the layout wherever you like.

![Large fixture, light](docs/screenshots/large-light.png)

- **Server:** `introspectSchema(query)` reads tables, columns, keys and indexes from
  `pg_catalog`. It works with any driver (pg, postgres.js, Kysely, Drizzle's pool) and with a
  role that has no rights on the tables.
- **React:** `<SchemaDiagram snapshot={…} />` with per-column edge handles, PK / FK / NULL
  badges, index badges, ON DELETE badges coloured by rule, per-table colours, resizable
  nodes, auto layout, a schema filter, minimap and controls.
- **CSS:** one stylesheet with prefixed classes (`psd-…`). It reads the shadcn/ui colour
  variables when the host has them and falls back to its own light and dark colours.

## Consuming this package

Install it straight from git:

```jsonc
"dependencies": {
  "pg-schema-react-flow": "github:rgb3000/pg-schema-react-flow#v0.1.0",
  "@xyflow/react": "^12.12.0",
  "react": "^19.0.0",
  "react-dom": "^19.0.0"
}
```

`react`, `react-dom` and `@xyflow/react` (12.5 or later) are **peer** dependencies: install
them yourself, so there is exactly one copy of each. The only regular dependency is
`@dagrejs/dagre`.

Four things are worth knowing before you adopt it:

**It ships raw TypeScript.** There is no build step and no `dist/`; your bundler compiles the
sources. In the browser build Vite needs nothing. For the server (SSR) build, Vite leaves
packages in `node_modules` to Node, which cannot load `.ts`, so list the package as
`noExternal`. With TanStack Start (or any Vite 8 app):

```ts
// vite.config.ts
export default defineConfig({
  ssr: { noExternal: ["pg-schema-react-flow"] },
  // …
})
```

**Your `tsc` checks these sources under your compiler options.** `skipLibCheck` does not
cover them. The package's own `tsconfig.json` is kept at least as strict as the strictest
consumer (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
`noPropertyAccessFromIndexSignature`, `erasableSyntaxOnly`, `noUnusedLocals`, …), so a clean
typecheck here should be clean in your app. If your app turns on a flag that is off here,
open an issue.

**Bundler resolution only.** Internal imports are extensionless, so this needs
`moduleResolution: "bundler"` and a bundler (Vite, Next with `transpilePackages`, esbuild).
It will not run under plain Node ESM without one.

**Developing against a local checkout.** Point the dependency at the folder:

```jsonc
"pg-schema-react-flow": "file:../pg-schema-react-flow"
```

pnpm copies the package's `src` into its store, so run `pnpm install` again after changing
the package. npm instead links the folder, which lets the package's own dev copy of React
leak in; use `npm install --install-links` there.

### Entry points

| Import | What | Runs on |
| --- | --- | --- |
| `pg-schema-react-flow` | types, `parseDiagramLayout` | anywhere, no dependencies |
| `pg-schema-react-flow/server` | `introspectSchema`, `assembleSnapshot` | server; no driver, no React |
| `pg-schema-react-flow/react` | `SchemaDiagram`, `useLocalStorageLayout` | browser; safe to import during SSR |
| `pg-schema-react-flow/styles.css` | the stylesheet, React Flow's included | import once |

## Server: reading the schema

`introspectSchema(query, options?)` takes a function that runs one SQL statement with
`$1`-style parameters and resolves to its rows. Adapters for the usual drivers:

```ts
import { introspectSchema } from "pg-schema-react-flow/server"

// pg (also what Drizzle's node-postgres driver sits on)
const snapshot = await introspectSchema((sql, params) => pool.query(sql, params).then((r) => r.rows))

// postgres.js (also Drizzle's postgres-js driver)
const snapshot = await introspectSchema((query, params) => sql.unsafe(query, params as never[]))

// Kysely
import { CompiledQuery } from "kysely"
const snapshot = await introspectSchema((sql, params) =>
  db.executeQuery(CompiledQuery.raw(sql, params)).then((r) => r.rows as Record<string, unknown>[])
)
```

Options:

```ts
introspectSchema(query, { schemas: ["public", "auth"] }) // only these
introspectSchema(query, { excludeSchemas: ["audit"] }) // all but these
```

By default every schema is read except `pg_catalog`, `information_schema`, `pg_toast*` and
`pg_temp*`. Ordinary and partitioned tables are listed (partitions too, each once).

Only `pg_catalog` is read, never `information_schema`: the latter hides tables the
connecting role has no privileges on, the catalogs do not. A read-only or locked-down role
sees the whole schema.

The result is plain JSON, safe to return from a tRPC procedure or a server function:

```ts
type SchemaSnapshot = {
  tables: {
    id: string // "schema.name", the node id
    schema: string
    name: string
    columns: { name; type; nullable; isPk; isFk; default }[] // type: "int4", "timestamptz", "text[]"
    indexes: { name; columns: string[]; unique }[] // non-primary indexes
  }[]
  relations: {
    id: string // "fromTable/constraint"
    name: string
    fromTable: string // table id
    fromColumns: string[] // composite keys keep their order
    toTable: string
    toColumns: string[]
    onDelete: CascadeRule // "CASCADE" | "SET NULL" | "SET DEFAULT" | "RESTRICT" | "NO ACTION"
    onUpdate: CascadeRule
  }[]
}
```

A foreign key into a schema that was not read keeps its FK badge but has no relation.

## React: the diagram

```tsx
import "pg-schema-react-flow/styles.css" // once, for example in the root route
import { SchemaDiagram, useLocalStorageLayout } from "pg-schema-react-flow/react"

function DatabasePage({ snapshot }: { snapshot: SchemaSnapshot }) {
  const layout = useLocalStorageLayout("admin-schema-layout")
  return <SchemaDiagram snapshot={snapshot} {...layout} style={{ height: "calc(100vh - 12rem)" }} />
}
```

A minimal TanStack Start setup, with the snapshot from a server function:

```tsx
import { createServerFn } from "@tanstack/react-start"
import { introspectSchema } from "pg-schema-react-flow/server"
import { pool } from "~/server/db"

export const getSchema = createServerFn().handler(() =>
  introspectSchema((sql, params) => pool.query(sql, params).then((r) => r.rows))
)

export const Route = createFileRoute("/admin/database")({
  loader: () => getSchema(),
  component: () => <DatabasePage snapshot={Route.useLoaderData()} />,
})
```

Props:

| Prop | |
| --- | --- |
| `snapshot` | the `SchemaSnapshot`. A new snapshot keeps the tables where they are and places new ones. |
| `layout?` | initial layout, read once on mount (uncontrolled after that) |
| `onLayoutChange?` | called 500 ms after the last drag end, resize end, colour change or reset, with the full layout |
| `labels?` | any subset of the texts, for translation (see `defaultLabels`) |
| `className?`, `style?` | on the outer frame |

The frame fills its parent (`width` and `height` 100 %, at least 480 px high) and has a
hairline border; size or restyle it through `className` or `style`. On the server and during
hydration it renders only the empty frame and draws after mount, so SSR markup always
matches.

With more than one schema, each node shows its schema, each schema gets a faint labelled
region, and a panel of chips hides or shows whole schemas.

### Storing the layout

`useLocalStorageLayout(key)` keeps the layout in the browser. To store it on the server
instead, give the diagram `layout` and `onLayoutChange` yourself:

```ts
type DiagramLayout = {
  positions: Record<string, { x: number; y: number; width?: number; height?: number }>
  colors: Record<string, string> // "#rrggbb"
}
```

- Keys are table ids (`schema.name`). Positions are rounded to whole pixels; `height` is only
  there for a table the user resized.
- Every report holds the whole layout for the current tables, so store it as one value and
  overwrite it. Tables that no longer exist drop out on the next save.
- Run what you load or receive through `parseDiagramLayout(value)` (from the root entry). It
  never throws, drops invalid entries, and accepts only hex colours, so it is safe on a
  request body and on an old stored value.
- Tables without a saved position (new since the last save) are laid out below the others.

### Auto layout

Each schema is laid out on its own: connected tables go through dagre (left to right,
referenced tables on the left), unconnected tables fill a grid, and the blocks are packed in
rows towards a wide shape. The schemas are then packed the same way, so ninety tables in six
schemas read as six clusters instead of one long row. "Reset layout" runs it again with the
measured table sizes. Edges leave and enter on whichever side faces the other table, and
`ON DELETE` badges hide when zoomed out too far to read.

## Styling

`styles.css` contains React Flow's stylesheet and the diagram's own, with every class
prefixed `psd-`. No Tailwind or other build setup is needed.

Colours come from these variables when the host defines them (shadcn/ui on Tailwind 4 keeps
complete colour values in them, which is what is expected):

`--background`, `--foreground`, `--card`, `--card-foreground`, `--popover`,
`--popover-foreground`, `--primary`, `--primary-foreground`, `--secondary`,
`--secondary-foreground`, `--muted`, `--muted-foreground`, `--border`, `--ring`,
`--destructive`, `--warning` (not stock shadcn; amber fallback), `--radius`, `--font-sans`,
`--font-mono`.

Without them the diagram uses its own neutral palette: light by default, dark under
`prefers-color-scheme: dark` or a `.dark` class on an ancestor (or on the frame). A `.light`
class forces light. React Flow's background, controls and minimap follow the same colours.

To restyle without those variables, set the `--psd-*` variables on the frame, for example
`<SchemaDiagram className="my-diagram" />` with
`.psd-root.my-diagram { --psd-primary: #0f766e; }`. The full list is at the top of
`src/styles.css`.

## Development

```
pnpm install
pnpm dev          # demo with an 8-table and a 90-table fixture, at localhost:5173
pnpm typecheck
pnpm lint
pnpm test
pnpm test:db      # starts a throwaway Postgres in Docker, runs the real-database tests
```

`pnpm test:db` loads `test/fixtures/*.sql` into a fresh `postgres:17-alpine` container,
introspects it as a role without table privileges through pg, postgres.js and Kysely,
refreshes `test/fixtures/*.json` (which the layout tests and the demo read) and removes the
container.

## Licence

MIT

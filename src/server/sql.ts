// Catalog queries. Only pg_catalog is read: information_schema hides tables the
// connecting role has no privileges on, the catalogs do not.
//
// Every query takes the same two parameters, both text or null:
//   $1  JSON array of schemas to include (null: every non-system schema)
//   $2  JSON array of schemas to exclude (null: none)
// Values are cast to text in SQL so drivers that parse types differently
// (pg, postgres.js) return the same plain strings, booleans and numbers.

const TARGET_TABLES = String.raw`
WITH target AS (
  SELECT c.oid, n.nspname::text AS table_schema, c.relname::text AS table_name
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p')
    AND CASE
      WHEN $1::text IS NULL THEN
        n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND n.nspname NOT LIKE 'pg\_toast%'
        AND n.nspname NOT LIKE 'pg\_temp%'
      ELSE n.nspname IN (SELECT jsonb_array_elements_text(($1::text)::jsonb))
    END
    AND n.nspname NOT IN (SELECT jsonb_array_elements_text(COALESCE(($2::text)::jsonb, '[]'::jsonb)))
)`

export const TABLES_SQL = `${TARGET_TABLES}
SELECT t.table_schema, t.table_name
FROM target t
ORDER BY 1, 2`

export const COLUMNS_SQL = `${TARGET_TABLES}
SELECT
  t.table_schema,
  t.table_name,
  a.attname::text AS column_name,
  a.attnum::int AS ordinal,
  ty.typname::text AS type_name,
  CASE WHEN ty.typcategory = 'A' THEN et.typname::text END AS element_type,
  a.attnotnull AS not_null,
  pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default_expr
FROM target t
JOIN pg_catalog.pg_attribute a
  ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
JOIN pg_catalog.pg_type ty ON ty.oid = a.atttypid
LEFT JOIN pg_catalog.pg_type et ON et.oid = ty.typelem
LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
ORDER BY 1, 2, 4`

// Foreign keys copied onto partitions (conparentid <> 0) are skipped, so each
// declared foreign key appears once. Primary keys of partitions are kept.
export const CONSTRAINTS_SQL = `${TARGET_TABLES}
SELECT
  t.table_schema,
  t.table_name,
  con.conname::text AS constraint_name,
  con.contype::text AS constraint_type,
  k.ord::int AS ordinal,
  a.attname::text AS column_name,
  rn.nspname::text AS ref_schema,
  rc.relname::text AS ref_table,
  ra.attname::text AS ref_column,
  con.confdeltype::text AS on_delete,
  con.confupdtype::text AS on_update
FROM target t
JOIN pg_catalog.pg_constraint con
  ON con.conrelid = t.oid
 AND (con.contype = 'p' OR (con.contype = 'f' AND con.conparentid = 0))
CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
LEFT JOIN pg_catalog.pg_class rc ON rc.oid = con.confrelid
LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid = rc.relnamespace
LEFT JOIN pg_catalog.pg_attribute ra
  ON ra.attrelid = con.confrelid AND ra.attnum = con.confkey[k.ord]
ORDER BY 1, 2, 3, 5`

// Key columns only (INCLUDE columns are left out). Expression parts come back
// as their SQL text.
export const INDEXES_SQL = `${TARGET_TABLES}
SELECT
  t.table_schema,
  t.table_name,
  i.relname::text AS index_name,
  ix.indisunique AS is_unique,
  ix.indisprimary AS is_primary,
  k.ord::int AS ordinal,
  CASE
    WHEN k.attnum > 0 THEN a.attname::text
    ELSE pg_catalog.pg_get_indexdef(ix.indexrelid, k.ord::int, true)
  END AS column_name
FROM target t
JOIN pg_catalog.pg_index ix ON ix.indrelid = t.oid
JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
CROSS JOIN LATERAL unnest(ix.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
WHERE k.ord <= ix.indnkeyatts
ORDER BY 1, 2, 3, 6`

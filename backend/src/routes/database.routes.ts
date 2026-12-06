import { Router } from 'express';
import { Pool } from 'pg';
import { authenticateToken, requireAdmin } from '../middleware/auth';

const router = Router();
router.use(authenticateToken, requireAdmin);

let sharedPool: Pool | null = null;
function getPool(): Pool {
  if (!sharedPool) {
    sharedPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 30000
    });
  }
  return sharedPool;
}

const quoteIdent = (name: string): string => `"${name.replace(/"/g, '""')}"`;

function serializeValue(val: any): any {
  if (val === null || val === undefined) return null;
  if (typeof val === 'bigint') {
    const asNum = Number(val);
    return Number.isSafeInteger(asNum) ? asNum : val.toString();
  }
  if (val instanceof Date) return val.toISOString();
  if (Buffer.isBuffer(val)) return `\\x${val.toString('hex')}`;
  if (Array.isArray(val)) return val.map(serializeValue);
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function serializeRows(rows: Record<string, any>[]): Record<string, any>[] {
  return rows.map((row) => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = serializeValue(v);
    }
    return out;
  });
}

async function getPublicTables(pool: Pool): Promise<string[]> {
  const res = await pool.query(
    `SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC`
  );
  return res.rows.map((r) => r.tablename as string);
}

interface TableMeta {
  columns: {
    name: string;
    dataType: string;
    isNullable: boolean;
    defaultValue: string | null;
    isPrimaryKey: boolean;
  }[];
  primaryKeys: string[];
}

async function getTableMeta(pool: Pool, tableName: string): Promise<TableMeta> {
  const [colsRes, pkRes] = await Promise.all([
    pool.query(
      `SELECT column_name, data_type, udt_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position ASC`,
      [tableName]
    ),
    pool.query(
      `SELECT kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.table_schema = 'public'
         AND tc.table_name = $1
         AND tc.constraint_type = 'PRIMARY KEY'
       ORDER BY kcu.ordinal_position ASC`,
      [tableName]
    )
  ]);

  const primaryKeys = pkRes.rows.map((r) => r.column_name as string);
  const pkSet = new Set(primaryKeys);

  return {
    primaryKeys,
    columns: colsRes.rows.map((c) => ({
      name: c.column_name,
      dataType: c.data_type === 'USER-DEFINED' ? c.udt_name : c.data_type,
      isNullable: c.is_nullable === 'YES',
      defaultValue: c.column_default,
      isPrimaryKey: pkSet.has(c.column_name)
    }))
  };
}

// 1. GET /api/database/overview — All tables, columns, row counts, sizes, and FK relationships
router.get('/overview', async (_req, res) => {
  try {
    const pool = getPool();

    const [dbInfoRes, tablesRes, colsRes, pkRes, fkRes] = await Promise.all([
      pool.query(`SELECT current_database() AS db_name, version() AS pg_version`),
      pool.query(`
        SELECT
          t.tablename AS table_name,
          pg_total_relation_size(quote_ident(t.schemaname) || '.' || quote_ident(t.tablename))::bigint AS size_bytes,
          pg_size_pretty(pg_total_relation_size(quote_ident(t.schemaname) || '.' || quote_ident(t.tablename))) AS size_pretty
        FROM pg_catalog.pg_tables t
        WHERE t.schemaname = 'public'
        ORDER BY t.tablename ASC
      `),
      pool.query(`
        SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default, ordinal_position
        FROM information_schema.columns
        WHERE table_schema = 'public'
        ORDER BY table_name ASC, ordinal_position ASC
      `),
      pool.query(`
        SELECT tc.table_name, kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
        WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY'
        ORDER BY tc.table_name, kcu.ordinal_position
      `),
      pool.query(`
        SELECT
          tc.constraint_name,
          kcu.table_name AS from_table,
          kcu.column_name AS from_column,
          ccu.table_name AS to_table,
          ccu.column_name AS to_column,
          rc.delete_rule,
          rc.update_rule
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage ccu
          ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
        LEFT JOIN information_schema.referential_constraints rc
          ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
        WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'
        ORDER BY kcu.table_name ASC, kcu.column_name ASC
      `)
    ]);

    const tableNames = tablesRes.rows.map((r) => r.table_name as string);

    // Compute exact live row counts safely in parallel
    const rowCounts = new Map<string, number>();
    await Promise.all(
      tableNames.map(async (tName) => {
        const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(tName)}`);
        rowCounts.set(tName, cntRes.rows[0]?.cnt ?? 0);
      })
    );

    const pkMap = new Map<string, string[]>();
    for (const row of pkRes.rows) {
      if (!pkMap.has(row.table_name)) pkMap.set(row.table_name, []);
      pkMap.get(row.table_name)!.push(row.column_name);
    }

    const fkLookup = new Map<string, { targetTable: string; targetColumn: string; constraintName: string; deleteRule: string }>();
    const relationships = fkRes.rows.map((r) => {
      fkLookup.set(`${r.from_table}.${r.from_column}`, {
        targetTable: r.to_table,
        targetColumn: r.to_column,
        constraintName: r.constraint_name,
        deleteRule: r.delete_rule || 'NO ACTION'
      });
      return {
        constraintName: r.constraint_name,
        fromTable: r.from_table,
        fromColumn: r.from_column,
        toTable: r.to_table,
        toColumn: r.to_column,
        deleteRule: r.delete_rule || 'NO ACTION',
        updateRule: r.update_rule || 'NO ACTION'
      };
    });

    const colsByTable = new Map<string, any[]>();
    for (const c of colsRes.rows) {
      if (!colsByTable.has(c.table_name)) colsByTable.set(c.table_name, []);
      const pks = pkMap.get(c.table_name) || [];
      const fk = fkLookup.get(`${c.table_name}.${c.column_name}`) || null;
      colsByTable.get(c.table_name)!.push({
        name: c.column_name,
        dataType: c.data_type === 'USER-DEFINED' ? c.udt_name : c.data_type,
        isNullable: c.is_nullable === 'YES',
        defaultValue: c.column_default,
        isPrimaryKey: pks.includes(c.column_name),
        foreignKey: fk
      });
    }

    const tables = tablesRes.rows.map((t) => ({
      name: t.table_name,
      rowCount: rowCounts.get(t.table_name) ?? 0,
      sizeBytes: Number(t.size_bytes || 0),
      sizePretty: t.size_pretty,
      primaryKeys: pkMap.get(t.table_name) || [],
      columns: colsByTable.get(t.table_name) || []
    }));

    res.json({
      dbName: dbInfoRes.rows[0]?.db_name || 'postgres',
      postgresVersion: (dbInfoRes.rows[0]?.pg_version || '').split(',')[0],
      tables,
      relationships
    });
  } catch (error: any) {
    console.error('Error fetching DB overview:', error);
    res.status(500).json({ error: error.message });
  }
});

// 2. GET /api/database/tables/:tableName/rows — Paginated, searchable, sortable rows
router.get('/tables/:tableName/rows', async (req, res) => {
  try {
    const pool = getPool();
    const validTables = await getPublicTables(pool);
    const tableName = req.params.tableName;

    if (!validTables.includes(tableName)) {
      return res.status(404).json({ error: `Table "${tableName}" not found` });
    }

    const meta = await getTableMeta(pool, tableName);
    const colNames = meta.columns.map((c) => c.name);

    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));
    const offset = (page - 1) * limit;
    const search = String(req.query.search || '').trim();

    const rawSortBy = String(req.query.sortBy || '');
    const sortBy = colNames.includes(rawSortBy)
      ? rawSortBy
      : meta.primaryKeys[0] || colNames[0] || '';
    const sortDir = String(req.query.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const params: any[] = [];
    let whereSql = '';
    if (search && colNames.length > 0) {
      params.push(`%${search}%`);
      const clauses = colNames.map((col) => `CAST(${quoteIdent(col)} AS TEXT) ILIKE $1`);
      whereSql = `WHERE (${clauses.join(' OR ')})`;
    }

    const quotedTable = quoteIdent(tableName);
    const orderSql = sortBy ? `ORDER BY ${quoteIdent(sortBy)} ${sortDir}` : '';

    const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${quotedTable} ${whereSql}`, params);
    const total = countRes.rows[0]?.cnt ?? 0;

    const dataParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const rowsRes = await pool.query(
      `SELECT * FROM ${quotedTable} ${whereSql} ${orderSql} LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      dataParams
    );

    res.json({
      tableName,
      primaryKeys: meta.primaryKeys,
      columns: meta.columns,
      rows: serializeRows(rowsRes.rows),
      total,
      page,
      limit
    });
  } catch (error: any) {
    console.error('Error fetching table rows:', error);
    res.status(500).json({ error: error.message });
  }
});

// 3. POST /api/database/tables/:tableName/rows — Insert a single row cleanly
router.post('/tables/:tableName/rows', async (req, res) => {
  try {
    const pool = getPool();
    const validTables = await getPublicTables(pool);
    const tableName = req.params.tableName;

    if (!validTables.includes(tableName)) {
      return res.status(404).json({ error: `Table "${tableName}" not found` });
    }

    const meta = await getTableMeta(pool, tableName);
    const validCols = new Set(meta.columns.map((c) => c.name));
    const data = req.body?.data || req.body || {};

    const insertCols: string[] = [];
    const values: any[] = [];
    for (const [k, v] of Object.entries(data)) {
      if (!validCols.has(k)) continue;
      if (v === '' || v === undefined) continue;
      insertCols.push(quoteIdent(k));
      values.push(v);
    }

    if (insertCols.length === 0) {
      return res.status(400).json({ error: 'Provide at least one valid column value to insert.' });
    }

    const placeholders = values.map((_, idx) => `$${idx + 1}`).join(', ');
    const sql = `INSERT INTO ${quoteIdent(tableName)} (${insertCols.join(', ')}) VALUES (${placeholders}) RETURNING *`;
    const result = await pool.query(sql, values);

    res.status(201).json({
      row: serializeRows(result.rows)[0] || null
    });
  } catch (error: any) {
    console.error('Error inserting row:', error);
    res.status(400).json({ error: error.message });
  }
});

// 4. PUT /api/database/tables/:tableName/rows — Update a row by primary key
router.put('/tables/:tableName/rows', async (req, res) => {
  try {
    const pool = getPool();
    const validTables = await getPublicTables(pool);
    const tableName = req.params.tableName;

    if (!validTables.includes(tableName)) {
      return res.status(404).json({ error: `Table "${tableName}" not found` });
    }

    const meta = await getTableMeta(pool, tableName);
    if (meta.primaryKeys.length === 0) {
      return res.status(400).json({ error: `Table "${tableName}" has no primary key; use the SQL Editor to update rows.` });
    }

    const validCols = new Set(meta.columns.map((c) => c.name));
    const pkValues: Record<string, any> = req.body?.primaryKey || {};
    const updates: Record<string, any> = req.body?.data || {};

    const setClauses: string[] = [];
    const params: any[] = [];

    for (const [k, v] of Object.entries(updates)) {
      if (!validCols.has(k) || meta.primaryKeys.includes(k)) continue;
      params.push(v === '' ? null : v);
      setClauses.push(`${quoteIdent(k)} = $${params.length}`);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No updatable columns provided.' });
    }

    const whereClauses: string[] = [];
    for (const pkCol of meta.primaryKeys) {
      if (pkValues[pkCol] === undefined || pkValues[pkCol] === null) {
        return res.status(400).json({ error: `Missing primary key value for "${pkCol}".` });
      }
      params.push(pkValues[pkCol]);
      whereClauses.push(`${quoteIdent(pkCol)} = $${params.length}`);
    }

    const sql = `UPDATE ${quoteIdent(tableName)} SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')} RETURNING *`;
    const result = await pool.query(sql, params);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Row not found.' });
    }

    res.json({ row: serializeRows(result.rows)[0] });
  } catch (error: any) {
    console.error('Error updating row:', error);
    res.status(400).json({ error: error.message });
  }
});

// 5. DELETE /api/database/tables/:tableName/rows — Delete a row by primary key
router.delete('/tables/:tableName/rows', async (req, res) => {
  try {
    const pool = getPool();
    const validTables = await getPublicTables(pool);
    const tableName = req.params.tableName;

    if (!validTables.includes(tableName)) {
      return res.status(404).json({ error: `Table "${tableName}" not found` });
    }

    const meta = await getTableMeta(pool, tableName);
    if (meta.primaryKeys.length === 0) {
      return res.status(400).json({ error: `Table "${tableName}" has no primary key; use the SQL Editor to delete rows.` });
    }

    const pkValues: Record<string, any> = req.body?.primaryKey || {};
    const params: any[] = [];
    const whereClauses: string[] = [];

    for (const pkCol of meta.primaryKeys) {
      if (pkValues[pkCol] === undefined || pkValues[pkCol] === null) {
        return res.status(400).json({ error: `Missing primary key value for "${pkCol}".` });
      }
      params.push(pkValues[pkCol]);
      whereClauses.push(`${quoteIdent(pkCol)} = $${params.length}`);
    }

    const sql = `DELETE FROM ${quoteIdent(tableName)} WHERE ${whereClauses.join(' AND ')} RETURNING *`;
    const result = await pool.query(sql, params);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Row not found.' });
    }

    res.json({ deleted: true, rowCount: result.rowCount });
  } catch (error: any) {
    console.error('Error deleting row:', error);
    res.status(400).json({ error: error.message });
  }
});

// 6. POST /api/database/query — Admin SQL Editor CRUD execution
router.post('/query', async (req, res) => {
  const sql = String(req.body?.sql || '').trim();
  if (!sql) {
    return res.status(400).json({ error: 'SQL query cannot be empty.' });
  }

  const pool = getPool();
  const client = await pool.connect();
  const startedAt = Date.now();

  try {
    await client.query('SET statement_timeout = 15000');
    const rawResult: any = await client.query(sql);
    const durationMs = Date.now() - startedAt;

    // pg returns an array of QueryResult if multiple statements were executed
    const finalResult = Array.isArray(rawResult) ? rawResult[rawResult.length - 1] : rawResult;
    const fields = Array.isArray(finalResult?.fields)
      ? finalResult.fields.map((f: any) => f.name as string)
      : [];
    const rows = Array.isArray(finalResult?.rows) ? serializeRows(finalResult.rows) : [];

    res.json({
      command: finalResult?.command || 'QUERY',
      rowCount: finalResult?.rowCount ?? rows.length,
      fields,
      rows,
      durationMs,
      statementsExecuted: Array.isArray(rawResult) ? rawResult.length : 1
    });
  } catch (error: any) {
    res.status(400).json({
      error: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      position: error.position,
      durationMs: Date.now() - startedAt
    });
  } finally {
    await client.query('RESET statement_timeout').catch(() => {});
    client.release();
  }
});

export default router;

'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import {
  Database,
  Table2,
  GitBranch,
  Terminal,
  ArrowLeft,
  RefreshCw,
  Search,
  Plus,
  Pencil,
  Trash2,
  Play,
  Key,
  Link2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  X,
  ZoomIn,
  ZoomOut,
  ArrowUpDown,
  Columns,
  Code2,
} from 'lucide-react';

interface ColumnMeta {
  name: string;
  dataType: string;
  isNullable: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
  foreignKey?: {
    targetTable: string;
    targetColumn: string;
    constraintName: string;
    deleteRule: string;
  } | null;
}

interface TableInfo {
  name: string;
  rowCount: number;
  sizeBytes: number;
  sizePretty: string;
  primaryKeys: string[];
  columns: ColumnMeta[];
}

interface RelationshipInfo {
  constraintName: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  deleteRule: string;
  updateRule: string;
}

interface DbOverview {
  dbName: string;
  postgresVersion: string;
  tables: TableInfo[];
  relationships: RelationshipInfo[];
}

interface QueryResult {
  command: string;
  rowCount: number;
  fields: string[];
  rows: Record<string, any>[];
  durationMs: number;
  statementsExecuted?: number;
}

const SQL_TEMPLATES = [
  {
    label: 'List Tables & PS4 Check',
    sql: 'SELECT id, number, name, "gameType", "ratePerHour", status FROM "Table" ORDER BY "gameType", number;'
  },
  {
    label: 'Add PS4 Station',
    sql: `INSERT INTO "Table" (number, name, "gameType", "ratePerHour", status)\nVALUES (1, 'PS4 Station 1', 'PS4', 80, 'available')\nRETURNING *;`
  },
  {
    label: 'List Staff Accounts',
    sql: 'SELECT id, username, name, role FROM "Staff" ORDER BY id ASC;'
  },
  {
    label: 'Top Unpaid Credits',
    sql: 'SELECT id, name, phone, "currentCreditDue", "lifetimeSpend", "lifetimePaid" FROM "Customer" WHERE "currentCreditDue" > 0 ORDER BY "currentCreditDue" DESC LIMIT 25;'
  },
  {
    label: 'Recent Visits',
    sql: 'SELECT id, "customerId", "staffUsername", status, "visitTotal", "paidAmount", "balanceDue", "startTime" FROM "Visit" ORDER BY "startTime" DESC LIMIT 25;'
  },
  {
    label: 'Update Example',
    sql: '-- Example: UPDATE "Table" SET "ratePerHour" = 100 WHERE "gameType" = \'PS4\' RETURNING *;\nSELECT * FROM "Table";'
  }
];

const QUERY_HISTORY_KEY = 'rebound_db_sql_history';

function formatCellPreview(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'object') {
    const str = JSON.stringify(val);
    return str.length > 90 ? `${str.slice(0, 90)}…` : str;
  }
  const str = String(val);
  return str.length > 90 ? `${str.slice(0, 90)}…` : str;
}

function isDangerousSql(sql: string): string | null {
  const cleaned = sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (/\b(DROP|TRUNCATE|ALTER)\b/i.test(cleaned)) {
    return 'This query modifies schema or drops/truncates data (DROP / TRUNCATE / ALTER).';
  }
  if (/\bDELETE\s+FROM\b/i.test(cleaned) && !/\bWHERE\b/i.test(cleaned)) {
    return 'This DELETE query has no WHERE clause and will delete ALL rows in the target table.';
  }
  if (/\bUPDATE\b/i.test(cleaned) && !/\bWHERE\b/i.test(cleaned)) {
    return 'This UPDATE query has no WHERE clause and will modify ALL rows in the target table.';
  }
  return null;
}

export default function DatabaseOperationsPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const isAdmin = Boolean(user && ['owner', 'admin'].includes((user.role || '').toLowerCase()));

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
    } else if (!authLoading && user && !isAdmin) {
      router.replace('/dashboard');
    }
  }, [user, authLoading, isAdmin, router]);

  const [activeTab, setActiveTab] = useState<'tables' | 'er' | 'sql'>('tables');
  const [overview, setOverview] = useState<DbOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState('');

  // Table Browser state
  const [selectedTableName, setSelectedTableName] = useState<string>('');
  const [tableFilter, setTableFilter] = useState('');
  const [tableSubTab, setTableSubTab] = useState<'rows' | 'schema'>('rows');
  const [rowsData, setRowsData] = useState<Record<string, any>[]>([]);
  const [rowsTotal, setRowsTotal] = useState(0);
  const [rowsPage, setRowsPage] = useState(1);
  const [rowsLimit] = useState(50);
  const [rowSearch, setRowSearch] = useState('');
  const [debouncedRowSearch, setDebouncedRowSearch] = useState('');
  const [sortBy, setSortBy] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loadingRows, setLoadingRows] = useState(false);
  const [rowsError, setRowsError] = useState('');

  // Row CRUD Modal state
  const [crudMode, setCrudMode] = useState<'insert' | 'edit' | null>(null);
  const [crudDraft, setCrudDraft] = useState<Record<string, string>>({});
  const [crudOriginalRow, setCrudOriginalRow] = useState<Record<string, any> | null>(null);
  const [crudSaving, setCrudSaving] = useState(false);
  const [crudError, setCrudError] = useState('');
  const [deleteTargetRow, setDeleteTargetRow] = useState<Record<string, any> | null>(null);
  const [deletingRow, setDeletingRow] = useState(false);

  // ER Diagram state
  const [selectedErTable, setSelectedErTable] = useState<string>('');
  const [erZoom, setErZoom] = useState<number>(1);

  // SQL Editor state
  const [sqlText, setSqlText] = useState(SQL_TEMPLATES[0].sql);
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlResult, setSqlResult] = useState<QueryResult | null>(null);
  const [sqlError, setSqlError] = useState('');
  const [sqlViewMode, setSqlViewMode] = useState<'table' | 'json'>('table');
  const [sqlConfirmWarning, setSqlConfirmWarning] = useState<string | null>(null);
  const [sqlHistory, setSqlHistory] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(QUERY_HISTORY_KEY);
      if (saved) setSqlHistory(JSON.parse(saved));
    } catch {}
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedRowSearch(rowSearch), 250);
    return () => clearTimeout(t);
  }, [rowSearch]);

  const loadOverview = async (keepSelection = true) => {
    try {
      setLoadingOverview(true);
      setOverviewError('');
      const res: DbOverview = await api.get('/database/overview');
      setOverview(res);
      if (!keepSelection || !selectedTableName || !res.tables.some((t) => t.name === selectedTableName)) {
        if (res.tables.length > 0) {
          const preferred = res.tables.find((t) => t.name === 'Table') || res.tables[0];
          setSelectedTableName(preferred.name);
        }
      }
    } catch (err: any) {
      setOverviewError(err.message || 'Failed to load database overview');
    } finally {
      setLoadingOverview(false);
    }
  };

  useEffect(() => {
    if (!authLoading && isAdmin) {
      loadOverview(false);
    }
  }, [authLoading, isAdmin]);

  const selectedTable = useMemo(
    () => overview?.tables.find((t) => t.name === selectedTableName) || null,
    [overview, selectedTableName]
  );

  const loadTableRows = async (tableName: string, page = rowsPage) => {
    if (!tableName) return;
    try {
      setLoadingRows(true);
      setRowsError('');
      const params = new URLSearchParams({
        page: String(page),
        limit: String(rowsLimit),
        sortDir
      });
      if (debouncedRowSearch) params.set('search', debouncedRowSearch);
      if (sortBy) params.set('sortBy', sortBy);

      const res = await api.get(`/database/tables/${encodeURIComponent(tableName)}/rows?${params.toString()}`);
      setRowsData(res.rows || []);
      setRowsTotal(res.total || 0);
    } catch (err: any) {
      setRowsError(err.message || 'Failed to load rows');
      setRowsData([]);
    } finally {
      setLoadingRows(false);
    }
  };

  useEffect(() => {
    if (!authLoading && isAdmin && selectedTableName && activeTab === 'tables') {
      loadTableRows(selectedTableName, rowsPage);
    }
  }, [authLoading, isAdmin, selectedTableName, rowsPage, debouncedRowSearch, sortBy, sortDir, activeTab]);

  const handleSelectTable = (tName: string) => {
    setSelectedTableName(tName);
    setRowsPage(1);
    setRowSearch('');
    setDebouncedRowSearch('');
    setSortBy('');
    setSortDir('desc');
  };

  const handleSortColumn = (colName: string) => {
    if (sortBy === colName) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(colName);
      setSortDir('asc');
    }
    setRowsPage(1);
  };

  const openInsertModal = () => {
    if (!selectedTable) return;
    const initial: Record<string, string> = {};
    for (const col of selectedTable.columns) {
      initial[col.name] = '';
    }
    setCrudDraft(initial);
    setCrudOriginalRow(null);
    setCrudError('');
    setCrudMode('insert');
  };

  const openEditModal = (row: Record<string, any>) => {
    if (!selectedTable) return;
    const initial: Record<string, string> = {};
    for (const col of selectedTable.columns) {
      const val = row[col.name];
      if (val === null || val === undefined) {
        initial[col.name] = '';
      } else if (typeof val === 'object') {
        initial[col.name] = JSON.stringify(val);
      } else {
        initial[col.name] = String(val);
      }
    }
    setCrudDraft(initial);
    setCrudOriginalRow(row);
    setCrudError('');
    setCrudMode('edit');
  };

  const parseDraftValue = (raw: string, col: ColumnMeta): any => {
    if (raw === '') return undefined;
    const dt = col.dataType.toLowerCase();
    if (dt.includes('bool')) {
      if (raw.toLowerCase() === 'true') return true;
      if (raw.toLowerCase() === 'false') return false;
    }
    if (dt.includes('int') || dt.includes('double') || dt.includes('numeric') || dt.includes('real') || dt.includes('float')) {
      const num = Number(raw);
      if (!Number.isNaN(num)) return num;
    }
    if (dt.includes('json')) {
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    }
    return raw;
  };

  const handleSaveCrud = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable) return;
    try {
      setCrudSaving(true);
      setCrudError('');

      if (crudMode === 'insert') {
        const payload: Record<string, any> = {};
        for (const col of selectedTable.columns) {
          const parsed = parseDraftValue(crudDraft[col.name] ?? '', col);
          if (parsed !== undefined) payload[col.name] = parsed;
        }
        await api.post(`/database/tables/${encodeURIComponent(selectedTable.name)}/rows`, { data: payload });
      } else if (crudMode === 'edit' && crudOriginalRow) {
        const pkPayload: Record<string, any> = {};
        for (const pk of selectedTable.primaryKeys) {
          pkPayload[pk] = crudOriginalRow[pk];
        }
        const updates: Record<string, any> = {};
        for (const col of selectedTable.columns) {
          if (col.isPrimaryKey) continue;
          const raw = crudDraft[col.name] ?? '';
          if (raw === '' && col.isNullable) {
            updates[col.name] = null;
          } else if (raw !== '') {
            updates[col.name] = parseDraftValue(raw, col);
          }
        }
        await api.put(`/database/tables/${encodeURIComponent(selectedTable.name)}/rows`, {
          primaryKey: pkPayload,
          data: updates
        });
      }

      setCrudMode(null);
      await Promise.all([loadTableRows(selectedTable.name, rowsPage), loadOverview(true)]);
    } catch (err: any) {
      setCrudError(err.message || 'Operation failed');
    } finally {
      setCrudSaving(false);
    }
  };

  const handleConfirmDeleteRow = async () => {
    if (!selectedTable || !deleteTargetRow) return;
    try {
      setDeletingRow(true);
      const pkPayload: Record<string, any> = {};
      for (const pk of selectedTable.primaryKeys) {
        pkPayload[pk] = deleteTargetRow[pk];
      }
      await api.delete(`/database/tables/${encodeURIComponent(selectedTable.name)}/rows`, {
        primaryKey: pkPayload
      });
      setDeleteTargetRow(null);
      await Promise.all([loadTableRows(selectedTable.name, rowsPage), loadOverview(true)]);
    } catch (err: any) {
      setRowsError(err.message || 'Delete failed');
      setDeleteTargetRow(null);
    } finally {
      setDeletingRow(false);
    }
  };

  const executeSqlQuery = async (bypassConfirm = false) => {
    const trimmed = sqlText.trim();
    if (!trimmed) return;

    if (!bypassConfirm) {
      const warning = isDangerousSql(trimmed);
      if (warning) {
        setSqlConfirmWarning(warning);
        return;
      }
    }

    try {
      setSqlConfirmWarning(null);
      setSqlRunning(true);
      setSqlError('');
      const res: QueryResult = await api.post('/database/query', { sql: trimmed });
      setSqlResult(res);

      // Update recent query history
      const nextHistory = [trimmed, ...sqlHistory.filter((q) => q !== trimmed)].slice(0, 10);
      setSqlHistory(nextHistory);
      try {
        localStorage.setItem(QUERY_HISTORY_KEY, JSON.stringify(nextHistory));
      } catch {}

      // Refresh overview counts if query modified data
      if (res.command && res.command !== 'SELECT' && res.command !== 'SHOW') {
        loadOverview(true);
      }
    } catch (err: any) {
      setSqlError(err.message || 'SQL execution failed');
      setSqlResult(null);
    } finally {
      setSqlRunning(false);
    }
  };

  // Compute structured ER Diagram layout coordinates for all public tables
  const erLayout = useMemo(() => {
    if (!overview) return { nodes: new Map<string, { x: number; y: number; w: number; h: number }>(), width: 1260, height: 900 };

    const lanes: string[][] = [
      ['Staff', 'Table', 'MenuItem', 'TableBooking'],
      ['Employee', 'EmployeePayout', 'EmployeeAttendance', 'BusinessExpense', 'CustomerFeedback'],
      ['Customer', 'Visit', 'LegacySession'],
      ['TablePlay', 'Order', 'Payment', 'CreditRecord']
    ];

    const tableMap = new Map(overview.tables.map((t) => [t.name, t]));
    const assigned = new Set<string>();
    const cols: TableInfo[][] = [[], [], [], []];

    lanes.forEach((laneNames, colIdx) => {
      for (const name of laneNames) {
        const t = tableMap.get(name);
        if (t) {
          cols[colIdx].push(t);
          assigned.add(name);
        }
      }
    });

    // Any extra/future Postgres tables go into the shortest column
    for (const t of overview.tables) {
      if (!assigned.has(t.name)) {
        let minIdx = 0;
        for (let i = 1; i < cols.length; i++) {
          if (cols[i].length < cols[minIdx].length) minIdx = i;
        }
        cols[minIdx].push(t);
      }
    }

    const colWidth = 276;
    const colGap = 52;
    const cardGapY = 26;
    const headerH = 40;
    const rowH = 23;
    const footerPad = 10;

    const nodes = new Map<string, { x: number; y: number; w: number; h: number }>();
    let maxH = 600;

    cols.forEach((colTables, colIdx) => {
      let curY = 28;
      const x = 24 + colIdx * (colWidth + colGap);
      for (const t of colTables) {
        const h = headerH + Math.max(1, t.columns.length) * rowH + footerPad;
        nodes.set(t.name, { x, y: curY, w: colWidth, h });
        curY += h + cardGapY;
      }
      if (curY + 24 > maxH) maxH = curY + 24;
    });

    return {
      nodes,
      width: 24 + cols.length * colWidth + (cols.length - 1) * colGap + 24,
      height: maxH
    };
  }, [overview]);

  const filteredTables = useMemo(() => {
    if (!overview) return [];
    const q = tableFilter.trim().toLowerCase();
    if (!q) return overview.tables;
    return overview.tables.filter((t) => t.name.toLowerCase().includes(q));
  }, [overview, tableFilter]);

  const erConnectionsForSelected = useMemo(() => {
    if (!overview || !selectedErTable) return { outgoing: [] as RelationshipInfo[], incoming: [] as RelationshipInfo[] };
    return {
      outgoing: overview.relationships.filter((r) => r.fromTable === selectedErTable),
      incoming: overview.relationships.filter((r) => r.toTable === selectedErTable)
    };
  }, [overview, selectedErTable]);

  if (authLoading || !user || !isAdmin) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(rowsTotal / rowsLimit));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Header Bar */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-8 py-4 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/dashboard')}
              className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Back to Floor Plan"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-lg font-bold text-slate-900 font-display flex items-center gap-2 flex-wrap">
                Database Operations
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-900 text-white font-mono">
                  PostgreSQL Admin
                </span>
                {overview && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                    {overview.dbName} • {overview.tables.length} tables • {overview.relationships.length} FKs
                  </span>
                )}
              </h1>
              <p className="text-xs text-slate-500">
                Inspect every PostgreSQL table, explore the full ER relationship diagram, and execute CRUD SQL queries
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
              {[
                { id: 'tables', label: 'Tables & Data', Icon: Table2 },
                { id: 'er', label: 'ER Diagram', Icon: GitBranch },
                { id: 'sql', label: 'SQL Editor', Icon: Terminal }
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  onClick={() => setActiveTab(id as any)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    activeTab === id
                      ? 'bg-white text-slate-900 shadow-sm border border-slate-200/70 font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <button
              onClick={() => {
                loadOverview(true);
                if (activeTab === 'tables' && selectedTableName) {
                  loadTableRows(selectedTableName, rowsPage);
                }
              }}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Refresh Database Metadata"
            >
              <RefreshCw className={`w-4 h-4 ${loadingOverview ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
        {overviewError && (
          <div className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{overviewError}</span>
          </div>
        )}

        {loadingOverview && !overview ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-16 flex flex-col items-center justify-center text-slate-400 space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-slate-600" />
            <p className="text-xs font-medium">Inspecting PostgreSQL tables, columns, and foreign key relationships...</p>
          </div>
        ) : overview && (
          <>
            {/* ============================================================== */}
            {/* TAB 1: TABLES & CRUD BROWSER                                   */}
            {/* ============================================================== */}
            {activeTab === 'tables' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Table List */}
                <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                  <div className="p-3.5 border-b border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono">
                        Public Tables ({overview.tables.length})
                      </span>
                      <Database className="w-3.5 h-3.5 text-slate-400" />
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={tableFilter}
                        onChange={(e) => setTableFilter(e.target.value)}
                        placeholder="Filter tables..."
                        className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="max-h-[640px] overflow-y-auto divide-y divide-slate-100">
                    {filteredTables.map((t) => {
                      const active = t.name === selectedTableName;
                      return (
                        <button
                          key={t.name}
                          onClick={() => handleSelectTable(t.name)}
                          className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            active ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className={`text-xs font-bold truncate font-mono ${active ? 'text-white' : 'text-slate-900'}`}>
                              {t.name}
                            </p>
                            <p className={`text-[10px] font-mono ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                              {t.columns.length} cols • {t.sizePretty}
                            </p>
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full font-mono shrink-0 ${
                              active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {t.rowCount.toLocaleString()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right Table Details: Rows & Schema */}
                <div className="lg:col-span-9 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                  {selectedTable ? (
                    <>
                      {/* Table Top Bar */}
                      <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="text-base font-extrabold text-slate-900 font-mono">
                              &quot;{selectedTable.name}&quot;
                            </h2>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono">
                              {selectedTable.rowCount.toLocaleString()} rows
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-mono">
                              {selectedTable.sizePretty}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Primary Key: {selectedTable.primaryKeys.length > 0 ? selectedTable.primaryKeys.join(', ') : 'None'}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <div className="flex bg-slate-100 p-1 rounded-lg border border-slate-200">
                            <button
                              onClick={() => setTableSubTab('rows')}
                              className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                                tableSubTab === 'rows' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                              }`}
                            >
                              Data Rows
                            </button>
                            <button
                              onClick={() => setTableSubTab('schema')}
                              className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer flex items-center gap-1 ${
                                tableSubTab === 'schema' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                              }`}
                            >
                              <Columns className="w-3 h-3" />
                              Schema ({selectedTable.columns.length})
                            </button>
                          </div>

                          <button
                            onClick={() => {
                              setSqlText(`SELECT * FROM "${selectedTable.name}" LIMIT 50;`);
                              setActiveTab('sql');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            Query in SQL
                          </button>

                          <button
                            onClick={openInsertModal}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Insert Row
                          </button>
                        </div>
                      </div>

                      {tableSubTab === 'rows' ? (
                        <>
                          {/* Search & Pagination Toolbar */}
                          <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="relative flex-1 max-w-sm">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={rowSearch}
                                onChange={(e) => {
                                  setRowSearch(e.target.value);
                                  setRowsPage(1);
                                }}
                                placeholder={`Search across ${selectedTable.name} columns...`}
                                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                            </div>

                            <div className="flex items-center gap-2 text-xs text-slate-600 font-mono">
                              <span>
                                Showing {rowsTotal === 0 ? 0 : (rowsPage - 1) * rowsLimit + 1}–
                                {Math.min(rowsPage * rowsLimit, rowsTotal)} of {rowsTotal.toLocaleString()}
                              </span>
                              <button
                                disabled={rowsPage <= 1 || loadingRows}
                                onClick={() => setRowsPage((p) => Math.max(1, p - 1))}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-bold">
                                {rowsPage} / {totalPages}
                              </span>
                              <button
                                disabled={rowsPage >= totalPages || loadingRows}
                                onClick={() => setRowsPage((p) => Math.min(totalPages, p + 1))}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {rowsError && (
                            <div className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                              {rowsError}
                            </div>
                          )}

                          {/* Rows Data Grid */}
                          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                            {loadingRows ? (
                              <div className="py-16 flex items-center justify-center text-slate-400 gap-2 text-xs">
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Loading rows...
                              </div>
                            ) : (
                              <table className="w-full text-xs text-left border-collapse">
                                <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                                  <tr>
                                    {selectedTable.primaryKeys.length > 0 && (
                                      <th className="px-3 py-2.5 text-[10px] font-bold text-slate-400 uppercase whitespace-nowrap">
                                        Actions
                                      </th>
                                    )}
                                    {selectedTable.columns.map((col) => (
                                      <th
                                        key={col.name}
                                        onClick={() => handleSortColumn(col.name)}
                                        className="px-3 py-2.5 text-[11px] font-bold text-slate-700 whitespace-nowrap cursor-pointer hover:bg-slate-100 select-none font-mono"
                                        title={`Sort by ${col.name}`}
                                      >
                                        <span className="inline-flex items-center gap-1">
                                          {col.isPrimaryKey && <Key className="w-3 h-3 text-amber-500" />}
                                          {col.foreignKey && <Link2 className="w-3 h-3 text-blue-500" />}
                                          {col.name}
                                          <ArrowUpDown className={`w-3 h-3 ${sortBy === col.name ? 'text-blue-600' : 'text-slate-300'}`} />
                                        </span>
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {rowsData.map((row, idx) => (
                                    <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                                      {selectedTable.primaryKeys.length > 0 && (
                                        <td className="px-3 py-2 whitespace-nowrap">
                                          <div className="flex items-center gap-1">
                                            <button
                                              onClick={() => openEditModal(row)}
                                              className="p-1 rounded-md text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                              title="Edit Row"
                                            >
                                              <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              onClick={() => setDeleteTargetRow(row)}
                                              className="p-1 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                              title="Delete Row"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        </td>
                                      )}
                                      {selectedTable.columns.map((col) => {
                                        const val = row[col.name];
                                        const isNull = val === null || val === undefined;
                                        return (
                                          <td
                                            key={col.name}
                                            className={`px-3 py-2 font-mono text-[11px] max-w-[260px] truncate ${
                                              isNull ? 'text-slate-300 italic' : 'text-slate-800'
                                            }`}
                                            title={isNull ? 'NULL' : typeof val === 'object' ? JSON.stringify(val) : String(val)}
                                          >
                                            {formatCellPreview(val)}
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  ))}
                                  {rowsData.length === 0 && (
                                    <tr>
                                      <td
                                        colSpan={selectedTable.columns.length + (selectedTable.primaryKeys.length > 0 ? 1 : 0)}
                                        className="py-12 text-center text-slate-400 text-xs"
                                      >
                                        No rows found in &quot;{selectedTable.name}&quot;
                                      </td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </>
                      ) : (
                        /* Schema View */
                        <div className="overflow-x-auto p-4">
                          <table className="w-full text-xs text-left">
                            <thead>
                              <tr className="border-b border-slate-200 text-[10px] font-bold text-slate-400 uppercase">
                                <th className="py-2 px-3">Column</th>
                                <th className="py-2 px-3">Type</th>
                                <th className="py-2 px-3">Nullable</th>
                                <th className="py-2 px-3">Default</th>
                                <th className="py-2 px-3">Keys / Relationship</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {selectedTable.columns.map((col) => (
                                <tr key={col.name} className="hover:bg-slate-50">
                                  <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{col.name}</td>
                                  <td className="py-2.5 px-3 font-mono text-indigo-700">{col.dataType}</td>
                                  <td className="py-2.5 px-3 font-mono text-slate-500">{col.isNullable ? 'YES' : 'NOT NULL'}</td>
                                  <td className="py-2.5 px-3 font-mono text-slate-500 max-w-xs truncate">
                                    {col.defaultValue || '—'}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {col.isPrimaryKey && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold font-mono">
                                          <Key className="w-2.5 h-2.5" /> PK
                                        </span>
                                      )}
                                      {col.foreignKey && (
                                        <button
                                          onClick={() => handleSelectTable(col.foreignKey!.targetTable)}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold font-mono hover:bg-blue-100 cursor-pointer"
                                        >
                                          <Link2 className="w-2.5 h-2.5" />
                                          → {col.foreignKey.targetTable}.{col.foreignKey.targetColumn} ({col.foreignKey.deleteRule})
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 2: FULL INTERACTIVE ER DIAGRAM                             */}
            {/* ============================================================== */}
            {activeTab === 'er' && (
              <div className="space-y-5">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                  <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                        PostgreSQL Entity-Relationship (ER) Diagram
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono">
                          {overview.tables.length} Tables • {overview.relationships.length} Foreign Keys
                        </span>
                      </h2>
                      <p className="text-xs text-slate-500">
                        Click any table card to highlight incoming &amp; outgoing connections. Amber = Primary Key, Blue = Foreign Key.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {selectedErTable && (
                        <button
                          onClick={() => setSelectedErTable('')}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Clear Selection
                        </button>
                      )}
                      <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                        <button
                          onClick={() => setErZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                          className="p-1 rounded text-slate-600 hover:bg-white cursor-pointer"
                          title="Zoom Out"
                        >
                          <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2 text-[11px] font-bold font-mono text-slate-700">
                          {Math.round(erZoom * 100)}%
                        </span>
                        <button
                          onClick={() => setErZoom((z) => Math.min(1.3, Number((z + 0.15).toFixed(2))))}
                          className="p-1 rounded text-slate-600 hover:bg-white cursor-pointer"
                          title="Zoom In"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Selected Table Connection Bar */}
                  {selectedErTable && (
                    <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-100 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <p className="font-bold text-slate-900 font-mono">
                          Selected: &quot;{selectedErTable}&quot;
                        </p>
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          <span className="font-semibold text-blue-700">
                            References ({erConnectionsForSelected.outgoing.length}):
                          </span>
                          {erConnectionsForSelected.outgoing.length > 0 ? (
                            erConnectionsForSelected.outgoing.map((r) => (
                              <span key={r.constraintName} className="px-2 py-0.5 rounded bg-white border border-blue-200 font-mono text-slate-700">
                                {r.fromColumn} → {r.toTable}.{r.toColumn}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400">None</span>
                          )}
                          <span className="font-semibold text-emerald-700 ml-2">
                            Referenced By ({erConnectionsForSelected.incoming.length}):
                          </span>
                          {erConnectionsForSelected.incoming.length > 0 ? (
                            erConnectionsForSelected.incoming.map((r) => (
                              <span key={r.constraintName} className="px-2 py-0.5 rounded bg-white border border-emerald-200 font-mono text-slate-700">
                                {r.fromTable}.{r.fromColumn}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400">None</span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          handleSelectTable(selectedErTable);
                          setActiveTab('tables');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold shrink-0 cursor-pointer hover:bg-slate-800"
                      >
                        Browse &quot;{selectedErTable}&quot; Rows →
                      </button>
                    </div>
                  )}

                  {/* Scrollable ER Canvas */}
                  <div className="overflow-auto bg-slate-50/80 p-4 max-h-[760px]">
                    <div
                      style={{
                        width: erLayout.width * erZoom,
                        height: erLayout.height * erZoom
                      }}
                      className="relative"
                    >
                      <div
                        style={{
                          width: erLayout.width,
                          height: erLayout.height,
                          transform: `scale(${erZoom})`,
                          transformOrigin: 'top left'
                        }}
                        className="relative"
                      >
                        {/* SVG Relationship Lines */}
                        <svg
                          width={erLayout.width}
                          height={erLayout.height}
                          className="absolute inset-0 pointer-events-none"
                        >
                          <defs>
                            <marker
                              id="er-arrow-default"
                              viewBox="0 0 10 10"
                              refX="9"
                              refY="5"
                              markerWidth="7"
                              markerHeight="7"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
                            </marker>
                            <marker
                              id="er-arrow-out"
                              viewBox="0 0 10 10"
                              refX="9"
                              refY="5"
                              markerWidth="8"
                              markerHeight="8"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb" />
                            </marker>
                            <marker
                              id="er-arrow-in"
                              viewBox="0 0 10 10"
                              refX="9"
                              refY="5"
                              markerWidth="8"
                              markerHeight="8"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
                            </marker>
                          </defs>

                          {overview.relationships.map((rel, idx) => {
                            const fromBox = erLayout.nodes.get(rel.fromTable);
                            const toBox = erLayout.nodes.get(rel.toTable);
                            if (!fromBox || !toBox) return null;

                            const fromTableObj = overview.tables.find((t) => t.name === rel.fromTable);
                            const toTableObj = overview.tables.find((t) => t.name === rel.toTable);
                            const fromColIdx = Math.max(
                              0,
                              fromTableObj?.columns.findIndex((c) => c.name === rel.fromColumn) ?? 0
                            );
                            const toColIdx = Math.max(
                              0,
                              toTableObj?.columns.findIndex((c) => c.name === rel.toColumn) ?? 0
                            );

                            const y1 = fromBox.y + 40 + fromColIdx * 23 + 11;
                            const y2 = toBox.y + 40 + toColIdx * 23 + 11;

                            const leftToRight = fromBox.x + fromBox.w <= toBox.x;
                            const rightToLeft = toBox.x + toBox.w <= fromBox.x;
                            const x1 = leftToRight ? fromBox.x + fromBox.w : rightToLeft ? fromBox.x : fromBox.x + fromBox.w;
                            const x2 = leftToRight ? toBox.x : rightToLeft ? toBox.x + toBox.w : toBox.x + toBox.w;

                            let pathD = '';
                            if (leftToRight || rightToLeft) {
                              const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
                              const cx1 = leftToRight ? x1 + dx : x1 - dx;
                              const cx2 = leftToRight ? x2 - dx : x2 + dx;
                              pathD = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
                            } else {
                              // Same column connection loops slightly to the right
                              const loopX = Math.max(x1, x2) + 34 + (idx % 3) * 8;
                              pathD = `M ${x1} ${y1} C ${loopX} ${y1}, ${loopX} ${y2}, ${x2} ${y2}`;
                            }

                            const isOutgoing = selectedErTable === rel.fromTable;
                            const isIncoming = selectedErTable === rel.toTable;
                            const isDimmed = Boolean(selectedErTable && !isOutgoing && !isIncoming);

                            const stroke = isOutgoing ? '#2563eb' : isIncoming ? '#059669' : '#94a3b8';
                            const strokeWidth = isOutgoing || isIncoming ? 2.4 : 1.4;
                            const markerEnd = isOutgoing
                              ? 'url(#er-arrow-out)'
                              : isIncoming
                              ? 'url(#er-arrow-in)'
                              : 'url(#er-arrow-default)';

                            return (
                              <path
                                key={rel.constraintName}
                                d={pathD}
                                fill="none"
                                stroke={stroke}
                                strokeWidth={strokeWidth}
                                strokeOpacity={isDimmed ? 0.16 : isOutgoing || isIncoming ? 0.95 : 0.65}
                                markerEnd={markerEnd}
                              />
                            );
                          })}
                        </svg>

                        {/* Table Cards */}
                        {overview.tables.map((t) => {
                          const pos = erLayout.nodes.get(t.name);
                          if (!pos) return null;
                          const isSelected = selectedErTable === t.name;
                          const isConnected = Boolean(
                            selectedErTable &&
                              overview.relationships.some(
                                (r) =>
                                  (r.fromTable === selectedErTable && r.toTable === t.name) ||
                                  (r.toTable === selectedErTable && r.fromTable === t.name)
                              )
                          );
                          const isDimmed = Boolean(selectedErTable && !isSelected && !isConnected);

                          return (
                            <div
                              key={t.name}
                              onClick={() => setSelectedErTable(isSelected ? '' : t.name)}
                              style={{ left: pos.x, top: pos.y, width: pos.w }}
                              className={`absolute rounded-xl bg-white border transition-all cursor-pointer select-none overflow-hidden shadow-xs ${
                                isSelected
                                  ? 'border-blue-600 ring-2 ring-blue-200 z-20 shadow-md'
                                  : isConnected
                                  ? 'border-emerald-500 ring-1 ring-emerald-200 z-10'
                                  : isDimmed
                                  ? 'border-slate-200 opacity-45'
                                  : 'border-slate-200 hover:border-slate-400'
                              }`}
                            >
                              <div
                                className={`px-3 h-[40px] flex items-center justify-between border-b ${
                                  isSelected
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-slate-900 text-white border-slate-800'
                                }`}
                              >
                                <span className="text-xs font-extrabold font-mono truncate">{t.name}</span>
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/15 text-white shrink-0">
                                  {t.rowCount}
                                </span>
                              </div>
                              <div className="py-1">
                                {t.columns.map((col) => (
                                  <div
                                    key={col.name}
                                    className="px-2.5 h-[23px] flex items-center justify-between text-[11px] font-mono hover:bg-slate-50"
                                  >
                                    <span className="flex items-center gap-1 min-w-0 truncate text-slate-800">
                                      {col.isPrimaryKey ? (
                                        <Key className="w-3 h-3 text-amber-500 shrink-0" />
                                      ) : col.foreignKey ? (
                                        <Link2 className="w-3 h-3 text-blue-500 shrink-0" />
                                      ) : (
                                        <span className="w-3 shrink-0" />
                                      )}
                                      <span className={`truncate ${col.isPrimaryKey ? 'font-bold' : ''}`}>
                                        {col.name}
                                      </span>
                                    </span>
                                    <span className="text-[10px] text-slate-400 ml-2 shrink-0">
                                      {col.dataType.replace('timestamp without time zone', 'timestamp').replace('character varying', 'varchar')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Foreign Key Reference Matrix */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                  <h3 className="text-sm font-bold text-slate-900 font-display mb-3">
                    Foreign Key Relationships ({overview.relationships.length})
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {overview.relationships.map((rel) => (
                      <div
                        key={rel.constraintName}
                        onClick={() => setSelectedErTable(rel.fromTable)}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] font-mono flex items-center justify-between gap-2 hover:border-blue-300 cursor-pointer"
                      >
                        <span className="truncate">
                          <strong className="text-slate-900">{rel.fromTable}</strong>.{rel.fromColumn} →{' '}
                          <strong className="text-blue-700">{rel.toTable}</strong>.{rel.toColumn}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500 shrink-0">
                          {rel.deleteRule}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 3: SQL EDITOR (FULL CRUD)                                  */}
            {/* ============================================================== */}
            {activeTab === 'sql' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-9 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                    <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 font-display">SQL Query &amp; CRUD Editor</h2>
                        <p className="text-xs text-slate-500">
                          Run SELECT, INSERT, UPDATE, or DELETE queries directly on PostgreSQL (Ctrl + Enter to run)
                        </p>
                      </div>
                      <button
                        onClick={() => executeSqlQuery(false)}
                        disabled={sqlRunning || !sqlText.trim()}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        {sqlRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                        Run Query
                      </button>
                    </div>

                    {/* Quick Templates */}
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold text-slate-400 uppercase mr-1">Templates:</span>
                      {SQL_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.label}
                          onClick={() => {
                            setSqlText(tpl.sql);
                            setSqlError('');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 cursor-pointer"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>

                    <textarea
                      value={sqlText}
                      onChange={(e) => setSqlText(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                          e.preventDefault();
                          executeSqlQuery(false);
                        }
                      }}
                      rows={8}
                      spellCheck={false}
                      placeholder='SELECT * FROM "Table" ORDER BY id;'
                      className="w-full p-4 font-mono text-xs bg-slate-950 text-emerald-300 focus:outline-none resize-y leading-relaxed"
                    />
                  </div>

                  {sqlError && (
                    <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-mono flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <div className="whitespace-pre-wrap">{sqlError}</div>
                    </div>
                  )}

                  {sqlResult && (
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-emerald-50/40">
                        <div className="flex items-center gap-2 text-xs">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          <span className="font-bold text-slate-900 font-mono">{sqlResult.command}</span>
                          <span className="text-slate-600 font-mono">
                            • {sqlResult.rowCount} {sqlResult.rowCount === 1 ? 'row' : 'rows'} • {sqlResult.durationMs}ms
                          </span>
                        </div>
                        <div className="flex bg-white border border-slate-200 p-0.5 rounded-lg">
                          <button
                            onClick={() => setSqlViewMode('table')}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                              sqlViewMode === 'table' ? 'bg-slate-900 text-white' : 'text-slate-600'
                            }`}
                          >
                            Table
                          </button>
                          <button
                            onClick={() => setSqlViewMode('json')}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                              sqlViewMode === 'json' ? 'bg-slate-900 text-white' : 'text-slate-600'
                            }`}
                          >
                            JSON
                          </button>
                        </div>
                      </div>

                      {sqlResult.rows.length > 0 ? (
                        sqlViewMode === 'table' ? (
                          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                                <tr>
                                  {sqlResult.fields.map((f) => (
                                    <th key={f} className="px-3 py-2 font-mono font-bold text-slate-700 whitespace-nowrap">
                                      {f}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {sqlResult.rows.map((r, idx) => (
                                  <tr key={idx} className="hover:bg-slate-50">
                                    {sqlResult.fields.map((f) => {
                                      const v = r[f];
                                      const isNull = v === null || v === undefined;
                                      return (
                                        <td
                                          key={f}
                                          className={`px-3 py-2 font-mono text-[11px] max-w-[280px] truncate ${
                                            isNull ? 'text-slate-300 italic' : 'text-slate-800'
                                          }`}
                                          title={isNull ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v)}
                                        >
                                          {formatCellPreview(v)}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <pre className="p-4 text-[11px] font-mono bg-slate-50 overflow-auto max-h-[460px] text-slate-800">
                            {JSON.stringify(sqlResult.rows, null, 2)}
                          </pre>
                        )
                      ) : (
                        <div className="p-6 text-center text-xs text-slate-500 font-mono">
                          Query completed ({sqlResult.command}, {sqlResult.rowCount} rows affected).
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Right Sidebar: Query History & Table Reference */}
                <div className="lg:col-span-3 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono mb-2.5">
                      Recent Queries
                    </h3>
                    {sqlHistory.length > 0 ? (
                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {sqlHistory.map((q, i) => (
                          <button
                            key={i}
                            onClick={() => setSqlText(q)}
                            className="w-full text-left p-2 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200/70 text-[11px] font-mono text-slate-700 truncate cursor-pointer"
                            title={q}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400">Queries you run appear here.</p>
                    )}
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono mb-2.5">
                      Quick Insert Name
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {overview.tables.map((t) => (
                        <button
                          key={t.name}
                          onClick={() => setSqlText(`SELECT * FROM "${t.name}" LIMIT 50;`)}
                          className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-mono font-semibold text-slate-700 cursor-pointer"
                        >
                          &quot;{t.name}&quot;
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Insert / Edit Row Modal */}
      {crudMode && selectedTable && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 font-mono">
                {crudMode === 'insert' ? `Insert into "${selectedTable.name}"` : `Edit "${selectedTable.name}" row`}
              </h3>
              <button
                onClick={() => setCrudMode(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCrud} className="flex-1 overflow-y-auto p-5 space-y-3">
              {crudError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {crudError}
                </div>
              )}
              {selectedTable.columns.map((col) => {
                const disabled = crudMode === 'edit' && col.isPrimaryKey;
                return (
                  <div key={col.name}>
                    <label className="flex items-center justify-between text-[11px] font-bold text-slate-600 font-mono mb-1">
                      <span>
                        {col.name}
                        {col.isPrimaryKey ? ' (PK)' : ''}
                      </span>
                      <span className="text-[10px] font-normal text-slate-400">
                        {col.dataType}{col.defaultValue ? ' • has default' : ''}
                      </span>
                    </label>
                    <input
                      type="text"
                      disabled={disabled}
                      value={crudDraft[col.name] ?? ''}
                      onChange={(e) => setCrudDraft((prev) => ({ ...prev, [col.name]: e.target.value }))}
                      placeholder={
                        crudMode === 'insert' && col.defaultValue
                          ? `Auto default (${col.defaultValue})`
                          : col.isNullable
                          ? 'NULL (leave empty)'
                          : 'Required value'
                      }
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                );
              })}

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCrudMode(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={crudSaving}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {crudSaving ? 'Saving...' : crudMode === 'insert' ? 'Insert Row' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Row Confirmation Modal */}
      {deleteTargetRow && selectedTable && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Delete Row from &quot;{selectedTable.name}&quot;?</h3>
                <p className="text-xs text-slate-500 mt-1 font-mono">
                  {selectedTable.primaryKeys.map((pk) => `${pk}=${deleteTargetRow[pk]}`).join(', ')}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteTargetRow(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDeleteRow}
                disabled={deletingRow}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {deletingRow ? 'Deleting...' : 'Delete Row'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dangerous SQL Confirmation Modal */}
      {sqlConfirmWarning && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Confirm Destructive SQL Query</h3>
                <p className="text-xs text-slate-600 mt-1">{sqlConfirmWarning}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setSqlConfirmWarning(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => executeSqlQuery(true)}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Run Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

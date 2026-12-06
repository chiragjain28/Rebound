export class TableAssignmentError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'TableAssignmentError';
    this.statusCode = statusCode;
  }
}

export interface LockedTableRow {
  id: number;
  number: number;
  name: string | null;
  gameType: string;
  ratePerHour: number | null;
  status: string;
}

/**
 * Acquire a PostgreSQL row-level FOR UPDATE lock on the target Table inside an
 * active transaction and verify no live (endTime IS NULL) TablePlay exists.
 * Concurrent /assign, /table/start, or /switch-table requests serialize on this lock.
 */
export async function lockTableForAssignment(tx: any, tableId: number): Promise<LockedTableRow> {
  if (!Number.isInteger(tableId) || tableId <= 0) {
    throw new TableAssignmentError('Invalid table ID', 400);
  }

  const rows: LockedTableRow[] = await tx.$queryRaw`
    SELECT id, number, name, "gameType", "ratePerHour", status
    FROM "Table"
    WHERE id = ${tableId}
    FOR UPDATE
  `;

  const table = rows[0];
  if (!table) {
    throw new TableAssignmentError('Table not found', 404);
  }

  const activePlay = await tx.tablePlay.findFirst({
    where: { tableId: table.id, endTime: null }
  });

  if (activePlay) {
    const label = table.name || `${table.gameType} Table ${table.number}`;
    throw new TableAssignmentError(`${label} is already occupied`, 400);
  }

  return table;
}

/**
 * Extract HTTP status & user-facing message for table lock or partial unique index errors.
 */
export function getTableAssignmentErrorStatus(error: any): { status: number; message: string } {
  if (error instanceof TableAssignmentError) {
    return { status: error.statusCode, message: error.message };
  }

  const pgCode = error?.code || error?.meta?.code;
  if (pgCode === 'P2002' || pgCode === '23505') {
    return {
      status: 409,
      message: 'This table is already occupied (duplicate start prevented).'
    };
  }

  return {
    status: 500,
    message: error?.message || 'Failed to assign table'
  };
}

/**
 * Ensure a DB-level partial unique index prevents more than one active
 * (endTime IS NULL) TablePlay on the same physical tableId.
 */
export async function ensureActiveTableUniqueIndex(prismaClient: any): Promise<void> {
  try {
    await prismaClient.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "TablePlay_one_active_per_table_idx"
      ON "TablePlay" ("tableId")
      WHERE "endTime" IS NULL AND "tableId" IS NOT NULL
    `);
  } catch (err: any) {
    console.warn(
      '[DB] Could not create TablePlay_one_active_per_table_idx (remove any existing duplicate active TablePlay rows first):',
      err?.message || err
    );
  }
}

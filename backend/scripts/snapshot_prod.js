const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

// Load local .env only when DATABASE_URL isn't already injected (e.g. outside Docker)
if (!process.env.DATABASE_URL) {
  try {
    require('dotenv').config({ path: path.join(__dirname, '../.env.local'), override: true });
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
  } catch {}
}

const DB_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/rebound_local';

function getIstTimestampFolder() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}_${get('hour')}-${get('minute')}-${get('second')}`;
}

function escapeCsv(val) {
  if (val === null || val === undefined) return '';
  const str = val instanceof Date ? val.toISOString() : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsv).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsv(row[h])).join(','));
  }
  return lines.join('\n') + '\n';
}

async function runSnapshot() {
  const client = new Client({ connectionString: DB_URL });
  await client.connect();

  try {
    const outDir = process.env.SNAPSHOT_DIR
      ? path.resolve(process.env.SNAPSHOT_DIR)
      : path.join(__dirname, '../snapshots', getIstTimestampFolder());

    fs.mkdirSync(outDir, { recursive: true });

    const customersRes = await client.query(`
      SELECT
        id,
        "firstName",
        "lastName",
        name,
        phone,
        "currentCreditDue",
        "advanceBalance",
        "lifetimeSpend",
        "lifetimePaid",
        "totalVisits",
        "createdAt",
        "updatedAt"
      FROM "Customer"
      ORDER BY id ASC
    `);

    const outstandingsRes = await client.query(`
      SELECT
        c.id AS customer_id,
        c.name AS customer_name,
        c.phone AS customer_phone,
        c."currentCreditDue" AS current_credit_due,
        c."advanceBalance" AS advance_balance,
        c."lifetimeSpend" AS lifetime_spend,
        c."lifetimePaid" AS lifetime_paid,
        COALESCE(COUNT(cr.id) FILTER (WHERE cr.status = 'unpaid'), 0)::int AS unpaid_records_count,
        COALESCE(SUM(cr.amount - cr."settledAmount") FILTER (WHERE cr.status = 'unpaid'), 0)::numeric AS unpaid_credits_sum,
        MIN(cr."createdAt") FILTER (WHERE cr.status = 'unpaid') AS oldest_unpaid_at,
        MAX(cr."createdAt") FILTER (WHERE cr.status = 'unpaid') AS latest_unpaid_at
      FROM "Customer" c
      LEFT JOIN "CreditRecord" cr ON cr."customerId" = c.id
      WHERE c."currentCreditDue" > 0
         OR EXISTS (SELECT 1 FROM "CreditRecord" cr2 WHERE cr2."customerId" = c.id AND cr2.status = 'unpaid')
      GROUP BY c.id, c.name, c.phone, c."currentCreditDue", c."advanceBalance", c."lifetimeSpend", c."lifetimePaid"
      ORDER BY c."currentCreditDue" DESC, c.name ASC
    `);

    const menuRes = await client.query(`
      SELECT id, name, category, price, "isActive"
      FROM "MenuItem"
      ORDER BY category ASC, id ASC
    `);

    const tablesRes = await client.query(`
      SELECT id, number, name, "gameType", "ratePerHour", status
      FROM "Table"
      ORDER BY "gameType" ASC, number ASC
    `);

    const customers = customersRes.rows;
    const outstandings = outstandingsRes.rows;
    const menuItems = menuRes.rows;
    const tables = tablesRes.rows;

    const totalOutstanding = outstandings.reduce(
      (sum, r) => sum + (Number(r.current_credit_due) || 0),
      0
    );
    const totalAdvanceWallet = customers.reduce(
      (sum, c) => sum + (Number(c.advanceBalance) || 0),
      0
    );

    // 1. customer_outstandings.csv
    fs.writeFileSync(
      path.join(outDir, 'customer_outstandings.csv'),
      toCsv(
        [
          'customer_id',
          'customer_name',
          'customer_phone',
          'current_credit_due',
          'unpaid_records_count',
          'unpaid_credits_sum',
          'oldest_unpaid_at',
          'latest_unpaid_at',
          'lifetime_spend',
          'lifetime_paid',
          'advance_balance'
        ],
        outstandings
      )
    );

    // 2. customers.csv
    fs.writeFileSync(
      path.join(outDir, 'customers.csv'),
      toCsv(
        [
          'id',
          'firstName',
          'lastName',
          'name',
          'phone',
          'currentCreditDue',
          'advanceBalance',
          'lifetimeSpend',
          'lifetimePaid',
          'totalVisits',
          'createdAt',
          'updatedAt'
        ],
        customers
      )
    );

    // 3. menu_items.csv
    fs.writeFileSync(
      path.join(outDir, 'menu_items.csv'),
      toCsv(['id', 'name', 'category', 'price', 'isActive'], menuItems)
    );

    // 4. snapshot.json
    const snapshotPayload = {
      capturedAtIst: path.basename(outDir),
      capturedAtIso: new Date().toISOString(),
      totals: {
        customersCount: customers.length,
        debtorsCount: outstandings.length,
        totalOutstandingRupees: Math.round(totalOutstanding * 100) / 100,
        totalAdvanceWalletRupees: Math.round(totalAdvanceWallet * 100) / 100,
        menuItemsCount: menuItems.length,
        tablesCount: tables.length
      },
      outstandings,
      customers,
      menuItems,
      tables
    };
    fs.writeFileSync(
      path.join(outDir, 'snapshot.json'),
      JSON.stringify(snapshotPayload, null, 2)
    );

    // 5. snapshot_summary.txt
    const topDebtors = outstandings
      .slice(0, 10)
      .map(
        (d, i) =>
          `  ${i + 1}. ${d.customer_name} (${d.customer_phone || '-'}) : Rs.${Number(d.current_credit_due).toFixed(2)}`
      )
      .join('\n');

    const summaryText = [
      '============================================================',
      `REBOUND PRODUCTION SNAPSHOT (${path.basename(outDir)} IST)`,
      '============================================================',
      `Total Customers      : ${customers.length}`,
      `Customers With Dues  : ${outstandings.length}`,
      `Total Outstanding    : Rs.${totalOutstanding.toFixed(2)}`,
      `Total Wallet Advance : Rs.${totalAdvanceWallet.toFixed(2)}`,
      `Menu Items           : ${menuItems.length}`,
      `Floor Tables         : ${tables.length}`,
      '',
      'Top 10 Outstandings:',
      topDebtors || '  (None)',
      '',
      `Files saved in: ${outDir}`,
      '============================================================',
      ''
    ].join('\n');

    fs.writeFileSync(path.join(outDir, 'snapshot_summary.txt'), summaryText);
    console.log(summaryText);
  } finally {
    await client.end();
  }
}

runSnapshot().catch((err) => {
  console.error('❌ Snapshot failed:', err.message);
  process.exit(1);
});

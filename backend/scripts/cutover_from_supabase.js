const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { Client } = require('pg');

if (!process.env.DATABASE_URL) {
  try {
    require('dotenv').config({ path: path.join(__dirname, '../.env.local'), override: true });
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
  } catch {}
}

const REMOTE_URL =
  process.env.SOURCE_DB_URL ||
  'postgresql://postgres.wkgbyztenamsplozxgoc:Rebound%402april26@aws-1-ap-south-1.pooler.supabase.com:5432/postgres';
const TARGET_URL =
  process.env.TARGET_DB_URL ||
  process.env.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/rebound_local';

const DRY_RUN = process.argv.includes('--snapshot-only');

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
  return `cutover_${get('year')}-${get('month')}-${get('day')}_${get('hour')}-${get('minute')}-${get('second')}`;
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

async function runCutover() {
  const snapStamp = getIstTimestampFolder();
  const outDir = process.env.SNAPSHOT_DIR
    ? path.resolve(process.env.SNAPSHOT_DIR)
    : path.join(__dirname, '../snapshots', snapStamp);
  fs.mkdirSync(outDir, { recursive: true });

  console.log('================================================================================');
  console.log(DRY_RUN
    ? '📸 SUPABASE READ-ONLY SCREENSHOT (--snapshot-only)'
    : '🚀 FINAL GO-LIVE CUTOVER: SUPABASE SNAPSHOT -> VPS POSTGRESQL');
  console.log(`   Snapshot folder: ${outDir}`);
  console.log('================================================================================\n');

  const remote = new Client({ connectionString: REMOTE_URL });
  await remote.connect();
  console.log('✅ Connected READ-ONLY to production Supabase.');

  const target = DRY_RUN ? null : new Client({ connectionString: TARGET_URL });
  if (target) {
    await target.connect();
    console.log(`✅ Connected to target PostgreSQL (${TARGET_URL.split('@')[1] || 'local'}).`);
  }

  try {
    // 1. Fetch live Supabase records (READ-ONLY)
    console.log('\n📥 Reading live Supabase snapshot...');
    const staff = (await remote.query('SELECT * FROM "Staff" ORDER BY id ASC')).rows;
    const tables = (await remote.query('SELECT * FROM "Table" ORDER BY id ASC')).rows;
    const menuItems = (await remote.query('SELECT * FROM "MenuItem" ORDER BY id ASC')).rows;
    const customers = (await remote.query('SELECT * FROM "Customer" ORDER BY id ASC')).rows;
    const sessions = (await remote.query('SELECT * FROM "Session" ORDER BY "startTime" ASC')).rows;
    const orders = (await remote.query('SELECT * FROM "Order" ORDER BY id ASC')).rows;
    const tablePlays = (await remote.query('SELECT * FROM "TablePlay" ORDER BY id ASC')).rows;
    const payments = (await remote.query('SELECT * FROM "Payment" ORDER BY id ASC')).rows;
    const udhars = (await remote.query('SELECT * FROM "Udhar" ORDER BY id ASC')).rows;

    console.log(`  - Staff: ${staff.length}, Tables: ${tables.length}, MenuItems: ${menuItems.length}`);
    console.log(`  - Customers: ${customers.length}, Sessions: ${sessions.length}, Orders: ${orders.length}`);
    console.log(`  - TablePlays: ${tablePlays.length}, Payments: ${payments.length}, Udhars: ${udhars.length}`);

    // Lookup maps
    const menuItemMap = new Map(menuItems.map((m) => [m.id, m]));
    const tableMap = new Map(tables.map((t) => [t.id, t]));
    const sessionById = new Map(sessions.map((s) => [s.id, s]));

    const phoneToCustomer = new Map();
    const nameToCustomer = new Map();
    const idToCustomer = new Map();

    let nextCustId = 1;
    const cleanCustomers = [];

    for (const c of customers) {
      const cleanPhone = (c.phone || '').trim();
      const cleanName = (c.name || '').trim();
      const parts = cleanName.split(/\s+/);
      const firstName = (c.firstName || parts[0] || 'Guest').trim();
      const lastName = (c.lastName || parts.slice(1).join(' ') || '').trim();
      const fullName = cleanName || `${firstName} ${lastName}`.trim() || 'Guest';

      const entry = {
        id: c.id,
        firstName,
        lastName,
        name: fullName,
        phone: cleanPhone,
        createdAt: c.createdAt || new Date(),
        updatedAt: c.updatedAt || new Date()
      };
      if (c.id >= nextCustId) nextCustId = c.id + 1;
      cleanCustomers.push(entry);
      idToCustomer.set(entry.id, entry);
      if (cleanPhone) phoneToCustomer.set(cleanPhone, entry);
      if (fullName) nameToCustomer.set(fullName.toLowerCase(), entry);
    }

    // Add any session customer missing from Customer table
    for (const s of sessions) {
      const sPhone = (s.customerPhone || '').trim();
      const sName = (s.customerName || '').trim();
      if (sPhone && !phoneToCustomer.has(sPhone)) {
        const parts = sName.split(/\s+/);
        const firstName = parts[0] || 'Guest';
        const lastName = parts.slice(1).join(' ') || '';
        const fullName = sName || 'Guest';
        const newEntry = {
          id: nextCustId++,
          firstName,
          lastName,
          name: fullName,
          phone: sPhone,
          createdAt: s.startTime || new Date(),
          updatedAt: s.endTime || new Date()
        };
        cleanCustomers.push(newEntry);
        idToCustomer.set(newEntry.id, newEntry);
        phoneToCustomer.set(sPhone, newEntry);
        if (fullName) nameToCustomer.set(fullName.toLowerCase(), newEntry);
      }
    }

    const defaultCust = cleanCustomers[0];
    const resolveCustomer = (sessionId, fallbackName) => {
      let cust = null;
      if (sessionId && sessionById.has(sessionId)) {
        const sess = sessionById.get(sessionId);
        const sPhone = (sess.customerPhone || '').trim();
        const sName = (sess.customerName || '').trim().toLowerCase();
        cust = (sPhone && phoneToCustomer.get(sPhone)) || (sName && nameToCustomer.get(sName));
      }
      if (!cust && fallbackName) {
        cust = nameToCustomer.get(fallbackName.trim().toLowerCase());
      }
      return cust || defaultCust;
    };

    // 2. Build exact Supabase Pre-Cutover Screenshot Metrics per Customer
    const supaStatsByCustId = new Map();
    for (const c of cleanCustomers) {
      supaStatsByCustId.set(c.id, {
        customer_id: c.id,
        customer_name: c.name,
        customer_phone: c.phone,
        supabase_sessions_count: 0,
        supabase_sessions_billed: 0,
        supabase_payments_total: 0,
        supabase_unpaid_udhar: 0,
        unpaid_udhar_count: 0,
        oldest_unpaid_at: null,
        latest_unpaid_at: null
      });
    }

    for (const s of sessions) {
      const cust = resolveCustomer(s.id, s.customerName);
      if (!cust) continue;
      const st = supaStatsByCustId.get(cust.id);
      st.supabase_sessions_count += 1;
      st.supabase_sessions_billed += Number(s.totalBill) || 0;
    }

    for (const p of payments) {
      const cust = resolveCustomer(p.sessionId, p.customerName);
      if (!cust) continue;
      const st = supaStatsByCustId.get(cust.id);
      st.supabase_payments_total += Number(p.amount) || 0;
    }

    for (const u of udhars) {
      if (u.status !== 'unpaid') continue;
      const cust = resolveCustomer(u.sessionId, u.customerName);
      if (!cust) continue;
      const st = supaStatsByCustId.get(cust.id);
      const amt = Number(u.amount) || 0;
      st.supabase_unpaid_udhar += amt;
      st.unpaid_udhar_count += 1;
      const dt = u.createdAt ? new Date(u.createdAt) : null;
      if (dt && (!st.oldest_unpaid_at || dt < st.oldest_unpaid_at)) st.oldest_unpaid_at = dt;
      if (dt && (!st.latest_unpaid_at || dt > st.latest_unpaid_at)) st.latest_unpaid_at = dt;
    }

    const supaOutstandings = Array.from(supaStatsByCustId.values())
      .filter((r) => r.supabase_unpaid_udhar > 0)
      .sort((a, b) => b.supabase_unpaid_udhar - a.supabase_unpaid_udhar || a.customer_name.localeCompare(b.customer_name));

    const supaTotalOutstanding = supaOutstandings.reduce((sum, r) => sum + r.supabase_unpaid_udhar, 0);

    // Save Supabase Screenshot Files
    fs.writeFileSync(
      path.join(outDir, 'supabase_customer_outstandings.csv'),
      toCsv(
        [
          'customer_id',
          'customer_name',
          'customer_phone',
          'supabase_unpaid_udhar',
          'unpaid_udhar_count',
          'oldest_unpaid_at',
          'latest_unpaid_at',
          'supabase_sessions_count',
          'supabase_sessions_billed',
          'supabase_payments_total'
        ],
        supaOutstandings
      )
    );

    fs.writeFileSync(
      path.join(outDir, 'supabase_customers.csv'),
      toCsv(['id', 'firstName', 'lastName', 'name', 'phone', 'createdAt', 'updatedAt'], cleanCustomers)
    );

    fs.writeFileSync(
      path.join(outDir, 'supabase_menu_items.csv'),
      toCsv(['id', 'name', 'category', 'price'], menuItems)
    );

    fs.writeFileSync(
      path.join(outDir, 'supabase_snapshot.json'),
      JSON.stringify(
        {
          capturedAtIst: snapStamp,
          capturedAtIso: new Date().toISOString(),
          totals: {
            customersCount: cleanCustomers.length,
            debtorsCount: supaOutstandings.length,
            supabaseUnpaidTotalRupees: Math.round(supaTotalOutstanding * 100) / 100,
            sessionsCount: sessions.length,
            paymentsCount: payments.length,
            udharsCount: udhars.length,
            menuItemsCount: menuItems.length,
            tablesCount: tables.length
          },
          outstandings: supaOutstandings,
          customers: cleanCustomers,
          menuItems,
          tables
        },
        null,
        2
      )
    );

    const topDebtorsTxt = supaOutstandings
      .slice(0, 15)
      .map(
        (d, i) =>
          `  ${i + 1}. ${d.customer_name} (${d.customer_phone || '-'}) : Rs.${d.supabase_unpaid_udhar.toFixed(2)}`
      )
      .join('\n');

    const supaSummary = [
      '================================================================================',
      `SUPABASE PRE-CUTOVER SNAPSHOT (${snapStamp} IST)`,
      '================================================================================',
      `Total Customers on Supabase : ${cleanCustomers.length}`,
      `Customers With Unpaid Udhar : ${supaOutstandings.length}`,
      `Total Unpaid Udhar          : Rs.${supaTotalOutstanding.toFixed(2)}`,
      `Total Sessions              : ${sessions.length}`,
      `Total Menu Items            : ${menuItems.length}`,
      `Total Floor Tables          : ${tables.length}`,
      '',
      'Top 15 Supabase Outstandings:',
      topDebtorsTxt || '  (None)',
      `Saved to: ${outDir}`,
      '================================================================================',
      ''
    ].join('\n');

    fs.writeFileSync(path.join(outDir, 'supabase_snapshot_summary.txt'), supaSummary);
    console.log('\n' + supaSummary);

    if (DRY_RUN) {
      console.log('ℹ️  --snapshot-only passed; target database was not modified.');
      return;
    }

    // 3. Copy Live Supabase Snapshot into Target PostgreSQL (preserving PS4 & admin/user logins)
    console.log('🔄 Migrating Supabase snapshot into target PostgreSQL...');

    const ordersBySession = new Map();
    for (const o of orders) {
      if (!ordersBySession.has(o.sessionId)) ordersBySession.set(o.sessionId, []);
      const item = menuItemMap.get(o.menuItemId);
      ordersBySession.get(o.sessionId).push({
        id: o.id,
        name: item?.name || 'Item',
        category: item?.category || 'General',
        price: Number(o.price) || (item ? Number(item.price) : 0),
        quantity: Number(o.quantity) || 1,
        total: (Number(o.price) || 0) * (Number(o.quantity) || 1),
        createdAt: o.createdAt
      });
    }

    const tablePlaysBySession = new Map();
    for (const tp of tablePlays) {
      if (!tablePlaysBySession.has(tp.sessionId)) tablePlaysBySession.set(tp.sessionId, []);
      const t = tableMap.get(tp.tableId);
      tablePlaysBySession.get(tp.sessionId).push({
        id: tp.id,
        tableName: t ? `${t.gameType} Table ${t.number}` : tp.gameType === 'PS4' ? 'PS4 Station' : tp.gameType,
        gameType: tp.gameType,
        playerCount: tp.playerCount || 1,
        startTime: tp.startTime,
        endTime: tp.endTime,
        cost: Number(tp.cost) || 0,
        createdBy: tp.createdBy || 'staff'
      });
    }

    const paymentsBySession = new Map();
    for (const p of payments) {
      if (!p.sessionId) continue;
      if (!paymentsBySession.has(p.sessionId)) paymentsBySession.set(p.sessionId, []);
      paymentsBySession.get(p.sessionId).push({
        id: p.id,
        amount: Number(p.amount) || 0,
        method: p.method || 'Cash',
        createdAt: p.createdAt
      });
    }

    await target.query('BEGIN');

    // Clear transactional data & Customer, keep Table (including PS4) & MenuItem links intact
    await target.query(
      'TRUNCATE TABLE "LegacySession", "TablePlay", "Order", "Visit", "Payment", "CreditRecord", "TableBooking", "InventoryTransaction", "CustomerFeedback", "Customer" CASCADE'
    );

    // Ensure Staff has ONLY admin (admin@123, owner) and user (user@123, staff)
    const adminHash = await bcrypt.hash('admin@123', 10);
    const userHash = await bcrypt.hash('user@123', 10);
    await target.query(
      `INSERT INTO "Staff" (username, "passwordHash", name, role)
       VALUES ('admin', $1, 'Admin', 'owner')
       ON CONFLICT (username) DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash", name = EXCLUDED.name, role = EXCLUDED.role`,
      [adminHash]
    );
    await target.query(
      `INSERT INTO "Staff" (username, "passwordHash", name, role)
       VALUES ('user', $1, 'Staff', 'staff')
       ON CONFLICT (username) DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash", name = EXCLUDED.name, role = EXCLUDED.role`,
      [userHash]
    );
    await target.query(`DELETE FROM "Staff" WHERE username NOT IN ('admin', 'user')`);

    // Upsert Supabase Tables by ("gameType", number) so any existing PS4 / custom names stay preserved
    await target.query(`SELECT setval('"Table_id_seq"', COALESCE((SELECT MAX(id) FROM "Table"), 1))`);
    for (const t of tables) {
      await target.query(
        `INSERT INTO "Table" (number, "gameType", status)
         VALUES ($1, $2, 'available')
         ON CONFLICT ("gameType", number) DO UPDATE SET status = 'available'`,
        [t.number, t.gameType]
      );
    }

    // Upsert Supabase MenuItems by id (preserves InventoryItem FK links)
    for (const m of menuItems) {
      await target.query(
        `INSERT INTO "MenuItem" (id, name, price, category, "isActive")
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, price = EXCLUDED.price, category = EXCLUDED.category, "isActive" = true`,
        [m.id, m.name, m.price, m.category]
      );
    }

    // Insert clean Customers
    const actualCustomerById = new Map();
    const actualCustomerByPhone = new Map();
    const actualCustomerByName = new Map();

    for (const c of cleanCustomers) {
      const res = await target.query(
        `INSERT INTO "Customer" (id, "firstName", "lastName", name, phone, "currentCreditDue", "lifetimeSpend", "lifetimePaid", "totalVisits", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 0, 0, 0, 0, $6, $7)
         ON CONFLICT (phone) DO UPDATE SET "firstName" = EXCLUDED."firstName", "lastName" = EXCLUDED."lastName", name = EXCLUDED.name
         RETURNING id, name, phone`,
        [c.id, c.firstName, c.lastName, c.name, c.phone, c.createdAt, c.updatedAt]
      );
      const inserted = res.rows[0];
      actualCustomerById.set(inserted.id, inserted);
      if (inserted.phone) actualCustomerByPhone.set(inserted.phone, inserted);
      if (inserted.name) actualCustomerByName.set(inserted.name.toLowerCase(), inserted);
    }
    const targetDefaultCust = actualCustomerById.values().next().value;

    const resolveTargetCust = (sessionId, fallbackName) => {
      let cust = null;
      if (sessionId && sessionById.has(sessionId)) {
        const sess = sessionById.get(sessionId);
        const sPhone = (sess.customerPhone || '').trim();
        const sName = (sess.customerName || '').trim().toLowerCase();
        cust = (sPhone && actualCustomerByPhone.get(sPhone)) || (sName && actualCustomerByName.get(sName));
      }
      if (!cust && fallbackName) {
        cust = actualCustomerByName.get(fallbackName.trim().toLowerCase());
      }
      return cust || targetDefaultCust;
    };

    // Archive historical Sessions into LegacySession (keeping Visit blank)
    for (const s of sessions) {
      const cust = resolveTargetCust(s.id, s.customerName);
      if (!cust) continue;

      const sOrders = ordersBySession.get(s.id) || [];
      const sPlays = tablePlaysBySession.get(s.id) || [];
      const sPayments = paymentsBySession.get(s.id) || [];

      const itemsTotal = sOrders.reduce((sum, o) => sum + o.total, 0) || Number(s.menuCost) || 0;
      const tablesTotal = sPlays.reduce((sum, p) => sum + p.cost, 0) || Number(s.gameCost) || 0;
      const customAmount = Number(s.customAmount) || 0;
      const totalBill = Number(s.totalBill) || itemsTotal + tablesTotal + customAmount;
      const paidAmount = sPayments.reduce((sum, p) => sum + p.amount, 0);
      const balanceDue = Math.max(0, totalBill - paidAmount);
      const paymentStatus = s.paymentStatus || (balanceDue === 0 ? 'paid' : paidAmount > 0 ? 'partially_paid' : 'credit');

      await target.query(
        `INSERT INTO "LegacySession" (
          id, "customerId", "customerName", "customerPhone",
          "startTime", "endTime", status, "staffUsername",
          "tablesTotal", "itemsTotal", "customAmount", "totalBill",
          "paidAmount", "balanceDue", "paymentStatus",
          orders, "tablePlays", payments, "createdAt"
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8,
          $9, $10, $11, $12,
          $13, $14, $15,
          $16, $17, $18, $19
        )`,
        [
          s.id,
          cust.id,
          s.customerName || cust.name,
          (s.customerPhone || '').trim() || cust.phone,
          s.startTime,
          s.endTime,
          s.status || 'completed',
          s.staffUsername || 'admin',
          tablesTotal,
          itemsTotal,
          customAmount,
          totalBill,
          paidAmount,
          balanceDue,
          paymentStatus,
          JSON.stringify(sOrders),
          JSON.stringify(sPlays),
          JSON.stringify(sPayments),
          s.startTime || new Date()
        ]
      );
    }

    // Insert Payments
    for (const p of payments) {
      const cust = resolveTargetCust(p.sessionId, p.customerName);
      if (!cust) continue;
      await target.query(
        `INSERT INTO "Payment" (id, "customerId", "visitId", amount, method, type, "createdAt")
         VALUES ($1, $2, NULL, $3, $4, $5, $6)`,
        [p.id, cust.id, Number(p.amount) || 0, p.method || 'Cash', p.type || 'credit_settlement', p.createdAt]
      );
    }

    // Insert CreditRecords from Udhar
    for (const u of udhars) {
      const cust = resolveTargetCust(u.sessionId, u.customerName);
      if (!cust) continue;
      const uAmount = Number(u.amount) || 0;
      const settledAmount = u.status === 'paid' ? uAmount : 0;
      await target.query(
        `INSERT INTO "CreditRecord" (id, "customerId", "visitId", amount, "settledAmount", status, notes, "createdAt")
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
        [u.id, cust.id, uAmount, settledAmount, u.status, u.notes || 'Historical Opening Udhar', u.createdAt]
      );
    }

    // Recompute exact Customer Totals
    await target.query(`
      WITH customer_metrics AS (
        SELECT
          c.id AS customer_id,
          COALESCE((
            SELECT SUM(cr.amount - cr."settledAmount")
            FROM "CreditRecord" cr
            WHERE cr."customerId" = c.id AND cr.status = 'unpaid'
          ), 0) AS current_credit_due,
          COALESCE((
            SELECT SUM(ls."totalBill")
            FROM "LegacySession" ls
            WHERE ls."customerId" = c.id
          ), 0) + COALESCE((
            SELECT SUM(v."visitTotal")
            FROM "Visit" v
            WHERE v."customerId" = c.id
          ), 0) AS lifetime_spend,
          COALESCE((
            SELECT SUM(p.amount)
            FROM "Payment" p
            WHERE p."customerId" = c.id
          ), 0) AS lifetime_paid,
          COALESCE((
            SELECT COUNT(*)
            FROM "Visit" v
            WHERE v."customerId" = c.id
          ), 0) AS total_visits
        FROM "Customer" c
      )
      UPDATE "Customer" c
      SET
        "currentCreditDue" = cm.current_credit_due,
        "lifetimeSpend" = GREATEST(
          cm.lifetime_spend,
          GREATEST(0, cm.lifetime_paid - COALESCE(c."advanceBalance", 0)) + cm.current_credit_due
        ),
        "lifetimePaid" = cm.lifetime_paid,
        "totalVisits" = cm.total_visits
      FROM customer_metrics cm
      WHERE c.id = cm.customer_id;
    `);

    // Reset Sequences
    await target.query(`SELECT setval('"Staff_id_seq"', COALESCE((SELECT MAX(id) FROM "Staff"), 1))`);
    await target.query(`SELECT setval('"Table_id_seq"', COALESCE((SELECT MAX(id) FROM "Table"), 1))`);
    await target.query(`SELECT setval('"MenuItem_id_seq"', COALESCE((SELECT MAX(id) FROM "MenuItem"), 1))`);
    await target.query(`SELECT setval('"Customer_id_seq"', COALESCE((SELECT MAX(id) FROM "Customer"), 1))`);
    await target.query(`SELECT setval('"CreditRecord_id_seq"', COALESCE((SELECT MAX(id) FROM "CreditRecord"), 1))`);
    await target.query(`SELECT setval('"Payment_id_seq"', COALESCE((SELECT MAX(id) FROM "Payment"), 1))`);

    await target.query('COMMIT');

    // 4. Post-cutover verification & VPS outstandings CSV
    const vpsOutstandingsRes = await target.query(`
      SELECT
        id AS customer_id,
        name AS customer_name,
        phone AS customer_phone,
        "currentCreditDue" AS vps_credit_due,
        "lifetimeSpend" AS lifetime_spend,
        "lifetimePaid" AS lifetime_paid
      FROM "Customer"
      WHERE "currentCreditDue" > 0
      ORDER BY "currentCreditDue" DESC, name ASC
    `);
    fs.writeFileSync(
      path.join(outDir, 'vps_customer_outstandings.csv'),
      toCsv(
        ['customer_id', 'customer_name', 'customer_phone', 'vps_credit_due', 'lifetime_spend', 'lifetime_paid'],
        vpsOutstandingsRes.rows
      )
    );

    const vpsTotalOutstanding = vpsOutstandingsRes.rows.reduce(
      (sum, r) => sum + (Number(r.vps_credit_due) || 0),
      0
    );
    const visitsCount = (await target.query('SELECT COUNT(*)::int AS cnt FROM "Visit"')).rows[0].cnt;
    const legacyCount = (await target.query('SELECT COUNT(*)::int AS cnt FROM "LegacySession"')).rows[0].cnt;
    const staffRows = (await target.query('SELECT username, role FROM "Staff" ORDER BY id ASC')).rows;
    const diff = Math.abs(supaTotalOutstanding - vpsTotalOutstanding);

    console.log('\n================================================================================');
    console.log('🎉 FINAL CUTOVER COMPLETE & VERIFIED!');
    console.log(`- LegacySession Archived      : ${legacyCount}`);
    console.log(`- Active Visit Count          : ${visitsCount} (Clean slate for live club)`);
    console.log(`- Supabase Unpaid Total       : Rs.${supaTotalOutstanding.toFixed(2)} (${supaOutstandings.length} debtors)`);
    console.log(`- VPS PostgreSQL Credit Total : Rs.${vpsTotalOutstanding.toFixed(2)} (${vpsOutstandingsRes.rows.length} debtors)`);
    console.log(`- Reconciliation Difference   : Rs.${diff.toFixed(2)} ${diff < 0.01 ? '✅ 100% EXACT MATCH' : '⚠️ CHECK DIFF'}`);
    console.log(`- Staff Logins                : ${staffRows.map((s) => `${s.username} (${s.role})`).join(', ')}`);
    console.log(`- Snapshot Proof Folder       : ${outDir}`);
    console.log('================================================================================\n');
  } catch (err) {
    if (target) {
      await target.query('ROLLBACK').catch(() => {});
    }
    console.error('❌ Cutover failed:', err);
    throw err;
  } finally {
    await remote.end();
    if (target) await target.end();
  }
}

runCutover()
  .then(() => process.exit(0))
  .catch(() => process.exit(1));

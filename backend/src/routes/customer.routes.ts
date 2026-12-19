import { Router } from 'express';
import { prisma } from '../index';
import { authenticateToken } from '../middleware/auth';
import { getPlayHourlyRate } from '../utils/pricing';
import { broadcast } from '../websocket';
import { reconcileCustomerWallet, applyAdvanceTowardsDebt } from '../services/walletReconciliation.service';
import { computeRealLifetimePaid, recalculateCustomerStats } from '../utils/customerStats';
import { normalizeIndianPhone } from '../utils/phone';

const router = Router();

// Helper: search customers handler
async function handleCustomerSearch(req: any, res: any) {
  try {
    const search = (((req.query.search || req.query.q) as string) || '').trim();

    let whereClause: any = {};
    if (search) {
      const tokens = search.split(/\s+/).filter(Boolean);
      whereClause = {
        AND: tokens.map((tok) => ({
          OR: [
            { firstName: { contains: tok, mode: 'insensitive' } },
            { lastName: { contains: tok, mode: 'insensitive' } },
            { name: { contains: tok, mode: 'insensitive' } },
            { 
              AND: [
                { phone: { contains: tok } },
                { NOT: { phone: { startsWith: 'WALK-' } } },
                { NOT: { phone: { startsWith: 'QUICK-' } } }
              ]
            }
          ]
        }))
      };
    }

    if (req.query.page !== undefined) {
      const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));
      const requestedPage = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
      const total = await prisma.customer.count({ where: whereClause });
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, totalPages);

      const customers = await prisma.customer.findMany({
        where: whereClause,
        orderBy: { name: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize
      });

      return res.json({ customers, total, page, pageSize, totalPages });
    }

    const customers = await prisma.customer.findMany({
      where: whereClause,
      orderBy: { name: 'asc' }
    });

    res.json(customers);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
}

// 1. GET /api/customers - Search customers by name, surname, or phone
router.get('/', authenticateToken, handleCustomerSearch);
router.get('/search', authenticateToken, handleCustomerSearch);

// 1b. GET /api/customers/all - Full customer directory list for autocompletes & modals
router.get('/all', authenticateToken, async (req, res) => {
  try {
    const customers = await prisma.customer.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        firstName: true,
        lastName: true,
        phone: true,
        currentCreditDue: true,
        advanceBalance: true,
        totalVisits: true
      }
    });

    const formatted = customers.map(c => ({
      id: c.id,
      name: c.name,
      customerName: c.name,
      firstName: c.firstName,
      lastName: c.lastName,
      phone: c.phone,
      customerPhone: c.phone,
      currentCreditDue: c.currentCreditDue,
      advanceBalance: c.advanceBalance || 0,
      totalVisits: c.totalVisits
    }));

    res.json(formatted);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Helper to get local date string YYYY-MM-DD
const getLocalDateStr = (d: Date | string | number = new Date()): string => {
  const date = new Date(d);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// 2. GET /api/customers/:phone/history - Comprehensive day-wise itemized visit & credit audit history
router.get('/:phone/history', authenticateToken, async (req, res) => {
  try {
    const rawParam = decodeURIComponent(req.params.phone.trim());
    let customer = await prisma.customer.findFirst({
      where: {
        OR: [
          { phone: rawParam },
          { name: { equals: rawParam, mode: 'insensitive' } },
          ...(!isNaN(Number(rawParam)) && Number(rawParam) > 0 && Number(rawParam) <= 2147483647 && rawParam.length <= 8 ? [{ id: Number(rawParam) }] : [])
        ]
      }
    });

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const customerId = customer.id;

    // Automatically reconcile any advance wallet balance against outstanding debts
    const recResult = await reconcileCustomerWallet(customerId);
    customer.advanceBalance = recResult.advanceBalance;
    customer.currentCreditDue = recResult.currentCreditDue;

    // Fetch all visits (active & completed) for this customer
    const visits = await prisma.visit.findMany({
      where: { customerId },
      include: {
        orders: {
          include: {
            menuItem: {
              select: { id: true, name: true, category: true, price: true }
            }
          },
          orderBy: { createdAt: 'asc' }
        },
        tablePlays: {
          include: {
            table: {
              select: { id: true, number: true, gameType: true, ratePerHour: true }
            }
          },
          orderBy: { startTime: 'asc' }
        },
        payments: {
          orderBy: { createdAt: 'asc' }
        },
        creditRecords: {
          orderBy: { createdAt: 'asc' }
        }
      },
      orderBy: { startTime: 'desc' }
    });

    // Fetch all historical legacy sessions for this customer
    const legacySessions = await prisma.legacySession.findMany({
      where: { customerId },
      orderBy: { startTime: 'desc' }
    });

    const legacySpend = legacySessions.reduce((sum, ls) => sum + (ls.totalBill || 0), 0);
    const legacyPaid = legacySessions.reduce((sum, ls) => sum + (ls.paidAmount || 0), 0);
    const earliestLegacy = legacySessions.length > 0 ? legacySessions[legacySessions.length - 1] : null;
    const memberSince = (earliestLegacy && new Date(earliestLegacy.startTime) < new Date(customer.createdAt))
      ? earliestLegacy.startTime
      : customer.createdAt;

    // Fetch all unpaid credit records for customer
    const unpaidCredits = await prisma.creditRecord.findMany({
      where: {
        customerId,
        status: 'unpaid'
      },
      include: {
        visit: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const currentCreditDue = unpaidCredits.reduce((sum, c) => sum + (c.amount - c.settledAmount), 0);

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const previousUnpaidCredits = unpaidCredits.filter(c => new Date(c.createdAt) < startOfToday);
    const previousCreditDue = previousUnpaidCredits.reduce((sum, c) => sum + (c.amount - c.settledAmount), 0);

    const todayStr = getLocalDateStr(new Date());

    // Fetch all credit settlements made by customer
    const creditSettlements = await prisma.payment.findMany({
      where: {
        customerId,
        type: 'credit_settlement'
      },
      include: {
        visit: true
      },
      orderBy: { createdAt: 'desc' }
    });
    const totalCreditSettledLifetime = creditSettlements.reduce((sum, cs) => sum + cs.amount, 0);

    // Group visits by local date of startTime (e.g. 23:30 on 19th Oct stays on 19th Oct)
    const daysMap = new Map<string, {
      date: string;
      formattedDate: string;
      isToday: boolean;
      totalDayBill: number;
      totalDayPaid: number;
      dayCreditAdded: number;
      dayUdharAdded: number;
      dayCreditSettled: number;
      visits: any[];
      creditSettlements: any[];
    }>();

    let totalLifetimeBill = 0;
    let totalLifetimePaid = 0;

    for (const v of visits) {
      // Calculate live table play cost for any in-progress plays
      const calculatedTablePlays = v.tablePlays.map(tp => {
        let cost = tp.cost;
        const rate = getPlayHourlyRate(tp);
        if (!tp.endTime) {
          const durationMinutes = Math.max(0, (Date.now() - new Date(tp.startTime).getTime()) / 60000);
          cost = Math.round((durationMinutes / 60) * rate);
        }
        return {
          id: tp.id,
          gameType: tp.gameType,
          tableName: tp.table ? `${tp.table.gameType} Table ${tp.table.number}` : (tp.gameType === 'PS4' ? 'PS4 Station' : tp.gameType),
          playerCount: tp.playerCount,
          startTime: tp.startTime,
          endTime: tp.endTime,
          cost,
          ratePerHour: rate,
          createdBy: tp.createdBy
        };
      });

      let visitTablesCost = v.tablesTotal;
      let visitTotal = v.visitTotal;
      if (v.status === 'active') {
        visitTablesCost = calculatedTablePlays.reduce((sum, p) => sum + p.cost, 0);
        visitTotal = Math.round((v.itemsTotal + visitTablesCost + v.customAmount) * 100) / 100;
      }

      totalLifetimeBill += visitTotal;
      const vPaid = v.payments
        .filter((p: any) => p.type !== 'credit_settlement' && p.type !== 'advance_deposit')
        .reduce((sum, p) => sum + p.amount, 0);
      const vCreditSettled = v.payments.filter((p: any) => p.type === 'credit_settlement').reduce((sum, p) => sum + p.amount, 0);
      totalLifetimePaid += vPaid;

      const dateKey = getLocalDateStr(v.startTime);
      const dateObj = new Date(v.startTime);
      const formattedDate = dateObj.toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });

      if (!daysMap.has(dateKey)) {
        daysMap.set(dateKey, {
          date: dateKey,
          formattedDate,
          isToday: dateKey === todayStr,
          totalDayBill: 0,
          totalDayPaid: 0,
          dayCreditAdded: 0,
          dayUdharAdded: 0,
          dayCreditSettled: 0,
          visits: [],
          creditSettlements: []
        });
      }

      const vSettledCredit = v.creditRecords.reduce((sum, c) => sum + (c.settledAmount || 0), 0);
      const vUnpaidCredit = v.creditRecords.filter(c => c.status === 'unpaid').reduce((sum, c) => sum + (c.amount - c.settledAmount), 0);
      const vTotalPaid = vPaid + vSettledCredit;
      // Only count credit_settlement payments that went towards OTHER older visits' debt
      // (avoid double-counting settlements that already paid off this visit's own creditRecords)
      const vExtraOldDebtSettled = Math.max(0, Math.round((vCreditSettled - vSettledCredit) * 100) / 100);
      const vNetCollected = Math.round((vTotalPaid + vExtraOldDebtSettled) * 100) / 100;
      const vBalanceDue = v.creditRecords.length > 0 ? vUnpaidCredit : Math.max(0, visitTotal - vPaid);
      let vPaymentStatus = v.paymentStatus;
      if (vBalanceDue === 0 && (vTotalPaid > 0 || visitTotal === 0)) {
        vPaymentStatus = 'paid';
      } else if (vBalanceDue > 0 && vTotalPaid > 0) {
        vPaymentStatus = 'partially_paid';
      }

      const dayGroup = daysMap.get(dateKey)!;
      dayGroup.totalDayBill += visitTotal;
      dayGroup.totalDayPaid += vTotalPaid;
      dayGroup.dayCreditAdded += vUnpaidCredit;
      dayGroup.dayUdharAdded += vUnpaidCredit;

      dayGroup.visits.push({
        id: v.id,
        status: v.status,
        startTime: v.startTime,
        endTime: v.endTime,
        totalBill: visitTotal,
        visitTotal,
        gameCost: visitTablesCost,
        tablesTotal: visitTablesCost,
        menuCost: v.itemsTotal,
        itemsTotal: v.itemsTotal,
        customAmount: v.customAmount,
        customAmountNote: v.customAmountNote || null,
        paidAmount: vTotalPaid,
        visitPaid: vPaid,
        creditSettledAmount: vExtraOldDebtSettled,
        totalCollected: vNetCollected,
        balanceDue: vBalanceDue,
        paymentStatus: vPaymentStatus,
        tablePlays: calculatedTablePlays,
        orders: v.orders.map(o => ({
          id: o.id,
          name: o.menuItem?.name || 'Item',
          category: o.menuItem?.category || 'General',
          price: o.price,
          quantity: o.quantity,
          total: o.price * o.quantity,
          createdAt: o.createdAt
        })),
        payments: v.payments.map(p => ({
          id: p.id,
          amount: p.amount,
          method: p.method,
          type: p.type,
          createdAt: p.createdAt
        })),
        creditRecords: v.creditRecords.map(c => ({
          id: c.id,
          amount: c.amount,
          settledAmount: c.settledAmount,
          due: c.amount - c.settledAmount,
          status: c.status,
          notes: c.notes,
          createdAt: c.createdAt
        })),
        udhars: v.creditRecords.map(c => ({
          id: c.id,
          amount: c.amount,
          status: c.status,
          createdAt: c.createdAt
        }))
      });
    }

    // Sort visits within each day chronologically
    for (const day of daysMap.values()) {
      day.visits.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    }

    // Record credit settlements into daily timeline
    for (const cs of creditSettlements) {
      const dateKey = getLocalDateStr(cs.createdAt);
      const dateObj = new Date(cs.createdAt);
      if (!daysMap.has(dateKey)) {
        daysMap.set(dateKey, {
          date: dateKey,
          formattedDate: dateObj.toLocaleDateString('en-IN', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            year: 'numeric'
          }),
          isToday: dateKey === todayStr,
          totalDayBill: 0,
          totalDayPaid: 0,
          dayCreditAdded: 0,
          dayUdharAdded: 0,
          dayCreditSettled: 0,
          visits: [],
          creditSettlements: []
        });
      }
      const dayGroup = daysMap.get(dateKey)!;
      if (!dayGroup.creditSettlements) dayGroup.creditSettlements = [];
      dayGroup.dayCreditSettled = (dayGroup.dayCreditSettled || 0) + cs.amount;
      dayGroup.creditSettlements.push({
        id: cs.id,
        amount: cs.amount,
        method: cs.method,
        timeStr: dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        visitId: cs.visitId,
        createdAt: cs.createdAt
      });
    }

    // Build structured history of debt settlements
    const debtSettlementHistory = creditSettlements.map(cs => {
      const dateObj = new Date(cs.createdAt);
      const dateKey = getLocalDateStr(cs.createdAt);
      const day = daysMap.get(dateKey);
      const visitIdx = cs.visit && day ? day.visits.findIndex((v: any) => v.id === cs.visit.id) : -1;
      const visitNumber = visitIdx >= 0 ? visitIdx + 1 : null;

      return {
        id: cs.id,
        amount: cs.amount,
        method: cs.method,
        date: dateKey,
        formattedDate: dateObj.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        }),
        timeStr: dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        visitId: cs.visitId,
        visitNumber,
        context: cs.visitId ? `Paid during Visit #${visitNumber || ''} checkout` : 'Direct Counter Credit Settlement',
        createdAt: cs.createdAt
      };
    });

    // Build structured breakdown of unpaid credits
    const unpaidCreditBreakdown = unpaidCredits.map(c => {
      const v = c.visit;
      const dateKey = v ? getLocalDateStr(v.startTime) : getLocalDateStr(c.createdAt);
      const day = daysMap.get(dateKey);
      const visitIdx = v && day ? day.visits.findIndex(visit => visit.id === v.id) : -1;
      const visitNumber = visitIdx >= 0 ? visitIdx + 1 : null;

      const dateObj = new Date(v ? v.startTime : c.createdAt);
      const formattedDate = dateObj.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
      const timeStr = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      return {
        id: c.id,
        amount: c.amount,
        settledAmount: c.settledAmount,
        due: c.amount - c.settledAmount,
        date: dateKey,
        formattedDate,
        timeStr,
        visitId: v?.id || c.visitId || null,
        sessionId: v?.id || c.visitId || null,
        visitNumber,
        isManual: !v,
        notes: (c.notes === 'Historical Opening Udhar' ? 'Historical Opening Credit' : c.notes) || (c.visitId ? `Visit #${visitNumber}` : 'Credit Balance'),
        visitTotal: v?.visitTotal || null,
        visitStatus: v?.status || null
      };
    });

    const timeline = Array.from(daysMap.values()).sort((a, b) => b.date.localeCompare(a.date));

    // =========================================================================
    // UNIFIED PASSBOOK LEDGER (Every Bill, Every Payment, + Single Old Outstandings Row)
    // =========================================================================
    const legacyCutoffAgg = await prisma.legacySession.aggregate({
      _max: { startTime: true, endTime: true }
    });
    const maxLegacyArchiveMs = Math.max(
      legacyCutoffAgg._max.startTime ? new Date(legacyCutoffAgg._max.startTime).getTime() : 0,
      legacyCutoffAgg._max.endTime ? new Date(legacyCutoffAgg._max.endTime).getTime() : 0
    );
    const DEFAULT_LEGACY_CUTOVER_MS = new Date('2026-12-05T19:00:00.000Z').getTime();
    const LEGACY_CUTOVER_MS = maxLegacyArchiveMs > 0
      ? Math.max(maxLegacyArchiveMs + 60_000, DEFAULT_LEGACY_CUTOVER_MS)
      : DEFAULT_LEGACY_CUTOVER_MS;
    const earliestVisitMs = visits.length > 0
      ? Math.min(...visits.map(v => new Date(v.startTime).getTime()))
      : LEGACY_CUTOVER_MS;
    const cutoverMs = Math.min(LEGACY_CUTOVER_MS, earliestVisitMs);

    const allCustomerPayments = await prisma.payment.findMany({
      where: { customerId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    });
    const allCustomerCredits = await prisma.creditRecord.findMany({
      where: { customerId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    });

    // Helper lookup for visit day-number labels
    const visitMetaMap = new Map<string, { visitNumber: number; formattedDate: string; startTime: Date; totalBill: number; balanceDue: number; paymentStatus: string }>();
    for (const day of daysMap.values()) {
      day.visits.forEach((dv, idx) => {
        visitMetaMap.set(dv.id, {
          visitNumber: idx + 1,
          formattedDate: new Date(dv.startTime).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
          startTime: dv.startTime,
          totalBill: dv.totalBill,
          balanceDue: dv.balanceDue,
          paymentStatus: dv.paymentStatus
        });
      });
    }

    const formatPassbookDate = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    const formatPassbookTime = (d: Date | string) => new Date(d).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });

    type RawPassbookEvent = {
      id: string;
      entryType: 'old_outstandings' | 'visit_bill' | 'payment' | 'wallet_deposit' | 'wallet_deduction' | 'refund' | 'manual_credit' | 'write_off';
      sortMs: number;
      sortTier: number;
      subOrder: number;
      timestamp: string;
      dateStr: string;
      formattedDate: string;
      timeStr: string;
      title: string;
      subtitle: string;
      method: string | null;
      billAmount: number;
      paidAmount: number;
      walletDelta: number;
      debtDelta: number;
      visitId: string | null;
      visitNumber: number | null;
      isUnpaid: boolean;
      unpaidAmount: number;
      statusLabel: string | null;
      details?: any;
    };

    const postCutEvents: RawPassbookEvent[] = [];

    // 1. Live & completed visits
    for (const day of daysMap.values()) {
      day.visits.forEach((v, idx) => {
        const vNum = idx + 1;
        const isQuickSale = typeof v.id === 'string' && v.id.startsWith('QS_');
        const tablesCount = (v.tablePlays || []).length;
        const itemsCount = (v.orders || []).reduce((sum: number, o: any) => sum + (o.quantity || 1), 0);

        const parts: string[] = [];
        if (tablesCount > 0) parts.push(`${tablesCount} ${tablesCount === 1 ? 'Table' : 'Tables'} (₹${Math.round(v.tablesTotal || 0)})`);
        if (itemsCount > 0) parts.push(`${itemsCount} ${itemsCount === 1 ? 'Item' : 'Items'} (₹${Math.round(v.itemsTotal || 0)})`);
        if ((v.customAmount || 0) !== 0) parts.push(`Custom (₹${Math.round(v.customAmount || 0)})`);
        if (parts.length === 0) parts.push('Visit Session');

        const isActive = v.status === 'active';
        const isLoss = v.paymentStatus === 'loss';
        const unpaidAmt = isLoss ? 0 : Math.round((v.balanceDue || 0) * 100) / 100;
        const statusLabel = isActive
          ? 'Live Active'
          : isLoss
          ? 'Written Off'
          : unpaidAmt === 0
          ? 'Paid'
          : (v.paidAmount || 0) > 0
          ? 'Partially Paid'
          : 'Unpaid';

        postCutEvents.push({
          id: `visit-${v.id}`,
          entryType: 'visit_bill',
          sortMs: new Date(v.startTime).getTime(),
          sortTier: 2,
          subOrder: vNum,
          timestamp: new Date(v.startTime).toISOString(),
          dateStr: getLocalDateStr(v.startTime),
          formattedDate: formatPassbookDate(v.startTime),
          timeStr: formatPassbookTime(v.startTime),
          title: isQuickSale ? 'Quick Sale Bill' : `Visit #${vNum} Bill`,
          subtitle: parts.join(' • '),
          method: null,
          billAmount: Math.round((v.totalBill || 0) * 100) / 100,
          paidAmount: 0,
          walletDelta: 0,
          debtDelta: Math.round((v.totalBill || 0) * 100) / 100,
          visitId: v.id,
          visitNumber: isQuickSale ? null : vNum,
          isUnpaid: unpaidAmt > 0,
          unpaidAmount: unpaidAmt,
          statusLabel,
          details: {
            startTime: v.startTime,
            endTime: v.endTime,
            status: v.status,
            tablesTotal: v.tablesTotal || 0,
            itemsTotal: v.itemsTotal || 0,
            customAmount: v.customAmount || 0,
            customAmountNote: v.customAmountNote || null,
            tablePlays: v.tablePlays || [],
            orders: v.orders || []
          }
        });

        // If an unsettled walk-in was written off as loss, reflect write-off so balance reaches 0
        if (isLoss && (v.balanceDue || 0) > 0) {
          const lossTime = v.endTime || v.startTime;
          postCutEvents.push({
            id: `loss-${v.id}`,
            entryType: 'write_off',
            sortMs: new Date(lossTime).getTime(),
            sortTier: 4,
            subOrder: 0,
            timestamp: new Date(lossTime).toISOString(),
            dateStr: getLocalDateStr(lossTime),
            formattedDate: formatPassbookDate(lossTime),
            timeStr: formatPassbookTime(lossTime),
            title: 'Walk-in Bill Written Off',
            subtitle: `Unsettled Visit #${vNum} marked as loss`,
            method: null,
            billAmount: 0,
            paidAmount: Math.round((v.balanceDue || 0) * 100) / 100,
            walletDelta: 0,
            debtDelta: -Math.round((v.balanceDue || 0) * 100) / 100,
            visitId: v.id,
            visitNumber: vNum,
            isUnpaid: false,
            unpaidAmount: 0,
            statusLabel: 'Written Off'
          });
        }
      });
    }

    // 2. Post-cutover manual CreditRecords without a visitId (if any)
    for (const cr of allCustomerCredits) {
      if (cr.visitId) continue;
      if (new Date(cr.createdAt).getTime() < cutoverMs) continue;
      const crDue = Math.max(0, Math.round((cr.amount - (cr.settledAmount || 0)) * 100) / 100);
      postCutEvents.push({
        id: `credit-${cr.id}`,
        entryType: 'manual_credit',
        sortMs: new Date(cr.createdAt).getTime(),
        sortTier: 1,
        subOrder: cr.id,
        timestamp: new Date(cr.createdAt).toISOString(),
        dateStr: getLocalDateStr(cr.createdAt),
        formattedDate: formatPassbookDate(cr.createdAt),
        timeStr: formatPassbookTime(cr.createdAt),
        title: 'Manual Credit Charge',
        subtitle: (cr.notes === 'Historical Opening Udhar' ? 'Historical Opening Credit' : cr.notes) || 'Added directly to account balance',
        method: null,
        billAmount: Math.round(cr.amount * 100) / 100,
        paidAmount: 0,
        walletDelta: 0,
        debtDelta: Math.round(cr.amount * 100) / 100,
        visitId: null,
        visitNumber: null,
        isUnpaid: crDue > 0,
        unpaidAmount: crDue,
        statusLabel: crDue > 0 ? 'Unpaid' : 'Paid'
      });
    }

    // 3. Post-cutover Payments (every rupee paid/deposited/deducted/refunded)
    const postCutPayments = allCustomerPayments.filter(p => Boolean(p.visitId) || new Date(p.createdAt).getTime() >= cutoverMs);
    for (const p of postCutPayments) {
      const vMeta = p.visitId ? visitMetaMap.get(p.visitId) : undefined;
      const visitLabel = p.visitId
        ? (p.visitId.startsWith('QS_')
          ? `Quick Sale (${vMeta?.formattedDate || formatPassbookDate(p.createdAt)})`
          : `Visit #${vMeta?.visitNumber || ''} (${vMeta?.formattedDate || formatPassbookDate(p.createdAt)})`)
        : null;

      if (p.type === 'advance_deposit') {
        postCutEvents.push({
          id: `pay-${p.id}`,
          entryType: 'wallet_deposit',
          sortMs: new Date(p.createdAt).getTime(),
          sortTier: 3,
          subOrder: p.id,
          timestamp: new Date(p.createdAt).toISOString(),
          dateStr: getLocalDateStr(p.createdAt),
          formattedDate: formatPassbookDate(p.createdAt),
          timeStr: formatPassbookTime(p.createdAt),
          title: 'Added to Wallet',
          subtitle: visitLabel ? `Excess saved from ${visitLabel}` : 'Direct advance wallet deposit',
          method: p.method || 'Cash',
          billAmount: 0,
          paidAmount: Math.round(p.amount * 100) / 100,
          walletDelta: Math.round(p.amount * 100) / 100,
          debtDelta: 0,
          visitId: p.visitId,
          visitNumber: vMeta?.visitNumber ?? null,
          isUnpaid: false,
          unpaidAmount: 0,
          statusLabel: 'Wallet'
        });
      } else if (p.type === 'transferred_to_advance_balance') {
        const amt = Math.abs(Math.round(p.amount * 100) / 100);
        postCutEvents.push({
          id: `pay-${p.id}`,
          entryType: 'wallet_deposit',
          sortMs: new Date(p.createdAt).getTime(),
          sortTier: 3,
          subOrder: p.id,
          timestamp: new Date(p.createdAt).toISOString(),
          dateStr: getLocalDateStr(p.createdAt),
          formattedDate: formatPassbookDate(p.createdAt),
          timeStr: formatPassbookTime(p.createdAt),
          title: 'Saved Surplus to Wallet',
          subtitle: visitLabel ? `Unused advance from ${visitLabel} moved to wallet` : 'Moved to advance wallet',
          method: 'Wallet',
          billAmount: 0,
          paidAmount: 0,
          walletDelta: amt,
          debtDelta: amt, // cancels excess from prior visit_payment on the same visit
          visitId: p.visitId,
          visitNumber: vMeta?.visitNumber ?? null,
          isUnpaid: false,
          unpaidAmount: 0,
          statusLabel: 'Wallet'
        });
      } else if (p.type === 'refund') {
        const amt = Math.abs(Math.round(p.amount * 100) / 100);
        postCutEvents.push({
          id: `pay-${p.id}`,
          entryType: 'refund',
          sortMs: new Date(p.createdAt).getTime(),
          sortTier: 3,
          subOrder: p.id,
          timestamp: new Date(p.createdAt).toISOString(),
          dateStr: getLocalDateStr(p.createdAt),
          formattedDate: formatPassbookDate(p.createdAt),
          timeStr: formatPassbookTime(p.createdAt),
          title: 'Cash / UPI Refunded',
          subtitle: visitLabel ? `Surplus refunded for ${visitLabel}` : 'Advance refunded to customer',
          method: p.method || 'Cash',
          billAmount: amt,
          paidAmount: 0,
          walletDelta: 0,
          debtDelta: amt,
          visitId: p.visitId,
          visitNumber: vMeta?.visitNumber ?? null,
          isUnpaid: false,
          unpaidAmount: 0,
          statusLabel: 'Refunded'
        });
      } else if (p.type === 'advance_deduction') {
        postCutEvents.push({
          id: `pay-${p.id}`,
          entryType: 'wallet_deduction',
          sortMs: new Date(p.createdAt).getTime(),
          sortTier: 3,
          subOrder: p.id,
          timestamp: new Date(p.createdAt).toISOString(),
          dateStr: getLocalDateStr(p.createdAt),
          formattedDate: formatPassbookDate(p.createdAt),
          timeStr: formatPassbookTime(p.createdAt),
          title: 'Paid from Wallet',
          subtitle: visitLabel ? `Auto-deducted for ${visitLabel}` : 'Paid from pre-paid wallet',
          method: 'Wallet',
          billAmount: 0,
          paidAmount: Math.round(p.amount * 100) / 100,
          walletDelta: -Math.round(p.amount * 100) / 100,
          debtDelta: -Math.round(p.amount * 100) / 100,
          visitId: p.visitId,
          visitNumber: vMeta?.visitNumber ?? null,
          isUnpaid: false,
          unpaidAmount: 0,
          statusLabel: 'Wallet'
        });
      } else if (p.type === 'credit_settlement') {
        const isWalletTransfer = p.method === 'Advance Deposit Transfer';
        postCutEvents.push({
          id: `pay-${p.id}`,
          entryType: isWalletTransfer ? 'wallet_deduction' : 'payment',
          sortMs: new Date(p.createdAt).getTime(),
          sortTier: 3,
          subOrder: p.id,
          timestamp: new Date(p.createdAt).toISOString(),
          dateStr: getLocalDateStr(p.createdAt),
          formattedDate: formatPassbookDate(p.createdAt),
          timeStr: formatPassbookTime(p.createdAt),
          title: isWalletTransfer ? 'Debt Paid from Wallet' : 'Balance Payment Received',
          subtitle: visitLabel ? `Cleared past dues during ${visitLabel}` : 'Direct counter balance settlement',
          method: isWalletTransfer ? 'Wallet' : (p.method || 'Cash'),
          billAmount: 0,
          paidAmount: Math.round(p.amount * 100) / 100,
          walletDelta: isWalletTransfer ? -Math.round(p.amount * 100) / 100 : 0,
          debtDelta: -Math.round(p.amount * 100) / 100,
          visitId: p.visitId,
          visitNumber: vMeta?.visitNumber ?? null,
          isUnpaid: false,
          unpaidAmount: 0,
          statusLabel: 'Paid'
        });
      } else {
        // visit_payment
        postCutEvents.push({
          id: `pay-${p.id}`,
          entryType: 'payment',
          sortMs: new Date(p.createdAt).getTime(),
          sortTier: 3,
          subOrder: p.id,
          timestamp: new Date(p.createdAt).toISOString(),
          dateStr: getLocalDateStr(p.createdAt),
          formattedDate: formatPassbookDate(p.createdAt),
          timeStr: formatPassbookTime(p.createdAt),
          title: 'Payment Received',
          subtitle: visitLabel ? `Paid for ${visitLabel}` : 'Visit payment collected',
          method: p.method || 'Cash',
          billAmount: 0,
          paidAmount: Math.round(p.amount * 100) / 100,
          walletDelta: 0,
          debtDelta: -Math.round(p.amount * 100) / 100,
          visitId: p.visitId,
          visitNumber: vMeta?.visitNumber ?? null,
          isUnpaid: false,
          unpaidAmount: 0,
          statusLabel: 'Paid'
        });
      }
    }

    // Compute exact post-cutover totals & derive opening Old Outstandings balance
    const activeVisitsDue = Math.round(
      Array.from(daysMap.values())
        .flatMap(d => d.visits)
        .filter(v => v.status === 'active')
        .reduce((sum, v) => sum + Math.max(0, (v.totalBill || 0) - (v.visitPaid || 0)), 0) * 100
    ) / 100;
    const unsettledWalkinDue = Math.round(
      Array.from(daysMap.values())
        .flatMap(d => d.visits)
        .filter(v => v.status !== 'active' && v.paymentStatus === 'unsettled')
        .reduce((sum, v) => sum + (v.balanceDue || 0), 0) * 100
    ) / 100;

    const endingDueWithActive = Math.round((currentCreditDue + activeVisitsDue + unsettledWalkinDue) * 100) / 100;
    const netPostCutDebtDelta = Math.round(postCutEvents.reduce((sum, ev) => sum + ev.debtDelta, 0) * 100) / 100;
    const oldOutstandingsOpening = Math.max(0, Math.round((endingDueWithActive - netPostCutDebtDelta) * 100) / 100);

    const preCutNullCredits = allCustomerCredits.filter(
      cr => !cr.visitId && new Date(cr.createdAt).getTime() < cutoverMs
    );
    const unpaidLegacyDue = Math.round(
      preCutNullCredits
        .filter(cr => cr.status === 'unpaid')
        .reduce((sum, cr) => sum + Math.max(0, cr.amount - (cr.settledAmount || 0)), 0) * 100
    ) / 100;
    const unpaidTodayVisitsDue = Math.round(
      unpaidCredits
        .filter(cr => cr.visitId && getLocalDateStr(cr.visit ? cr.visit.startTime : cr.createdAt) === todayStr)
        .reduce((sum, cr) => sum + Math.max(0, cr.amount - (cr.settledAmount || 0)), 0) * 100
    ) / 100;
    const unpaidEarlierVisitsDue = Math.round(
      unpaidCredits
        .filter(cr => cr.visitId && getLocalDateStr(cr.visit ? cr.visit.startTime : cr.createdAt) !== todayStr)
        .reduce((sum, cr) => sum + Math.max(0, cr.amount - (cr.settledAmount || 0)), 0) * 100
    ) / 100;

    // Include single "Old Outstandings" row whenever customer has legacy sessions, historical credits, or non-zero carried balance
    const hasLegacyHistory = legacySessions.length > 0 || preCutNullCredits.length > 0 || oldOutstandingsOpening > 0;
    const chronologicalEvents: RawPassbookEvent[] = [...postCutEvents];

    if (hasLegacyHistory) {
      const earliestLegacyDt = earliestLegacy?.startTime
        || (preCutNullCredits[0]?.createdAt)
        || new Date(cutoverMs);
      const latestLegacyDt = (legacySessions[0]?.startTime)
        || (preCutNullCredits[preCutNullCredits.length - 1]?.createdAt)
        || new Date(cutoverMs);

      const dateRangeLabel = legacySessions.length > 0
        ? `${legacySessions.length} Legacy ${legacySessions.length === 1 ? 'Session' : 'Sessions'} (${formatPassbookDate(earliestLegacyDt)} – ${formatPassbookDate(latestLegacyDt)})`
        : 'Previous Historical Account';

      const legTimeMs = Math.min(new Date(latestLegacyDt).getTime(), cutoverMs - 1000);
      chronologicalEvents.push({
        id: 'old-outstandings',
        entryType: 'old_outstandings',
        sortMs: legTimeMs,
        sortTier: 0,
        subOrder: 0,
        timestamp: new Date(legTimeMs).toISOString(),
        dateStr: getLocalDateStr(latestLegacyDt),
        formattedDate: formatPassbookDate(latestLegacyDt),
        timeStr: formatPassbookTime(latestLegacyDt),
        title: 'Old Outstandings',
        subtitle: oldOutstandingsOpening > 0
          ? `${dateRangeLabel} • Balance carried forward`
          : `${dateRangeLabel} • All cleared`,
        method: null,
        billAmount: oldOutstandingsOpening,
        paidAmount: 0,
        walletDelta: 0,
        debtDelta: oldOutstandingsOpening,
        visitId: null,
        visitNumber: null,
        isUnpaid: unpaidLegacyDue > 0,
        unpaidAmount: unpaidLegacyDue,
        statusLabel: unpaidLegacyDue > 0 ? 'Unpaid' : 'Cleared',
        details: {
          legacyCount: legacySessions.length,
          legacyTotalBilled: Math.round(legacySpend * 100) / 100,
          legacyPaidBeforeCutover: Math.round(legacyPaid * 100) / 100,
          openingBalance: oldOutstandingsOpening,
          currentRemainingDue: unpaidLegacyDue,
          dateRangeLabel
        }
      });
    }

    // Sort strictly oldest -> newest to compute exact running balance & running wallet
    chronologicalEvents.sort((a, b) => {
      if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
      if (a.sortTier !== b.sortTier) return a.sortTier - b.sortTier;
      return a.subOrder - b.subOrder;
    });

    let runningDue = 0;
    let runningWallet = 0;
    const passbookAsc = chronologicalEvents.map(ev => {
      runningDue = Math.round((runningDue + ev.debtDelta) * 100) / 100;
      runningWallet = Math.max(0, Math.round((runningWallet + ev.walletDelta) * 100) / 100);
      return {
        ...ev,
        runningDue,
        runningWallet
      };
    });

    const passbook = passbookAsc.reverse();

    const postCutManualCreditSpend = allCustomerCredits
      .filter(cr => !cr.visitId && new Date(cr.createdAt).getTime() >= cutoverMs)
      .reduce((sum, cr) => sum + (cr.amount || 0), 0);
    const totalLifetimePayment = await computeRealLifetimePaid(customerId);
    const billedLifetimeSpend = totalLifetimeBill + legacySpend + postCutManualCreditSpend;
    const settledPlusDueSpend = Math.max(0, totalLifetimePayment - (customer.advanceBalance || 0)) + currentCreditDue;
    const totalLifetimeSpend = Math.round(Math.max(billedLifetimeSpend, settledPlusDueSpend) * 100) / 100;

    res.json({
      customer: {
        id: customer.id,
        name: customer.name,
        firstName: customer.firstName,
        lastName: customer.lastName,
        phone: customer.phone,
        memberSince,
        totalVisits: visits.length,
        totalLegacySessions: legacySessions.length,
        lifetimeSpend: totalLifetimeSpend,
        lifetimePaid: totalLifetimePayment,
        currentCreditDue,
        currentUdharDue: currentCreditDue,
        unpaidLegacyDue,
        unpaidTodayVisitsDue,
        unpaidEarlierVisitsDue,
        activeVisitsDue,
        totalCreditSettledLifetime,
        advanceBalance: customer.advanceBalance || 0,
        previousCreditDue,
        previousUdharDue: previousCreditDue,
        unpaidCreditsBreakdown: unpaidCreditBreakdown,
        unpaidUdharsBreakdown: unpaidCreditBreakdown,
        debtSettlementHistory
      },
      passbook,
      timeline,
      legacySessions: legacySessions.map(ls => ({
        id: ls.id,
        startTime: ls.startTime,
        endTime: ls.endTime,
        status: ls.status,
        staffUsername: ls.staffUsername,
        tablesTotal: ls.tablesTotal,
        itemsTotal: ls.itemsTotal,
        customAmount: ls.customAmount,
        totalBill: ls.totalBill,
        paidAmount: ls.paidAmount,
        balanceDue: ls.balanceDue,
        paymentStatus: ls.paymentStatus,
        orders: ls.orders || [],
        tablePlays: ls.tablePlays || [],
        payments: ls.payments || []
      }))
    });
  } catch (error: any) {
    console.error('Error in customer history:', error);
    res.status(500).json({ error: error.message });
  }
});

// 3. GET /api/customers/:phone/payments - Get last payments for customer
router.get('/:phone/payments', authenticateToken, async (req, res) => {
  try {
    const phone = req.params.phone.trim();
    const customer = await prisma.customer.findFirst({
      where: {
        OR: [
          { phone },
          { name: { equals: phone, mode: 'insensitive' } }
        ]
      }
    });

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const payments = await prisma.payment.findMany({
      where: { customerId: customer.id },
      include: {
        visit: {
          select: {
            id: true,
            status: true,
            visitTotal: true
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      take: 10
    });

    res.json(payments);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// 3b. GET /api/customers/:phone/eligibility - Deletion eligibility check (guarantees CustomerManagerModal can verify status safely)
router.get('/:phone/eligibility', authenticateToken, async (req, res) => {
  try {
    const rawParam = decodeURIComponent(req.params.phone.trim());
    const customer = await prisma.customer.findFirst({
      where: {
        OR: [
          { phone: rawParam },
          { name: { equals: rawParam, mode: 'insensitive' } },
          ...(!isNaN(Number(rawParam)) && Number(rawParam) > 0 && Number(rawParam) <= 2147483647 && rawParam.length <= 8 ? [{ id: Number(rawParam) }] : [])
        ]
      }
    });

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const [activeVisit, unpaidCredit] = await Promise.all([
      prisma.visit.findFirst({
        where: { customerId: customer.id, status: 'active' },
        include: {
          tablePlays: {
            where: { endTime: null },
            include: { table: true }
          }
        }
      }),
      prisma.creditRecord.findFirst({
        where: { customerId: customer.id, status: 'unpaid' }
      })
    ]);

    const hasActiveSession = !!activeVisit;
    const hasUnpaidCredit = !!unpaidCredit || (customer.currentCreditDue > 0);
    const canDelete = !hasActiveSession && !hasUnpaidCredit;

    let activeSessionInfo = null;
    if (activeVisit) {
      const runningPlay = activeVisit.tablePlays?.[0];
      const tableName = runningPlay?.table?.name || (runningPlay?.table ? `${runningPlay.table.gameType} Table ${runningPlay.table.number}` : runningPlay?.gameType || 'Active Table');
      activeSessionInfo = {
        id: activeVisit.id,
        tableName
      };
    }

    res.json({
      canDelete,
      hasActiveSession,
      activeSession: activeSessionInfo,
      hasUnpaidCredit,
      currentCreditDue: customer.currentCreditDue
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// 4. POST /api/customers - Add a new customer
router.post('/', authenticateToken, async (req, res) => {
  try {
    const { firstName, lastName, phone } = req.body;

    if (!firstName || !firstName.trim()) {
      return res.status(400).json({ error: 'First name is required' });
    }
    if (!phone || !phone.trim()) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    // Standardize and validate strictly 10 digits (never silently truncate arbitrary >10 digit inputs)
    const phoneCheck = normalizeIndianPhone(phone);
    if (!phoneCheck.valid) {
      return res.status(400).json({ error: phoneCheck.error });
    }
    const cleanPhone = phoneCheck.phone;

    const cleanFirst = firstName.trim();
    const cleanLast = (lastName || '').trim();
    const fullName = (cleanFirst + ' ' + cleanLast).trim();

    // Strict Uniqueness Check: Check exact or 10-digit phone (ignore WALK- and QUICK- placeholders)
    const existing = await prisma.customer.findFirst({
      where: {
        AND: [
          { NOT: { phone: { startsWith: 'WALK-' } } },
          { NOT: { phone: { startsWith: 'QUICK-' } } },
          {
            OR: [
              { phone: cleanPhone },
              { phone: { endsWith: cleanPhone } }
            ]
          }
        ]
      }
    });

    if (existing) {
      return res.status(409).json({ 
        error: `Customer already exists with phone number ${cleanPhone} (${existing.name}). Duplicate phone numbers are strictly prohibited.`,
        existingCustomer: existing
      });
    }

    const customer = await prisma.customer.create({
      data: {
        firstName: cleanFirst,
        lastName: cleanLast,
        name: fullName,
        phone: cleanPhone
      }
    });

    res.status(201).json(customer);
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(409).json({
        error: 'A customer with this phone number already exists in the database. Duplicate phone numbers are strictly prohibited.'
      });
    }
    res.status(500).json({ error: error.message });
  }
});

// 5. PUT /api/customers/:phone - Edit First Name and Surname (Phone is strictly immutable)
router.put('/:phone', authenticateToken, async (req, res) => {
  try {
    const phone = req.params.phone.trim();
    const { firstName, lastName } = req.body;

    if (!firstName || !firstName.trim()) {
      return res.status(400).json({ error: 'First name is required' });
    }

    const existing = await prisma.customer.findUnique({
      where: { phone }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const cleanFirst = firstName.trim();
    const cleanLast = (lastName || '').trim();
    const newFullName = (cleanFirst + ' ' + cleanLast).trim();

    const updatedCustomer = await prisma.customer.update({
      where: { phone },
      data: {
        firstName: cleanFirst,
        lastName: cleanLast,
        name: newFullName
      }
    });

    res.json(updatedCustomer);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// 5b. POST /api/customers/:idOrPhone/register-walkin - Upgrade a temporary walk-in to a permanent registered customer
router.post('/:idOrPhone/register-walkin', authenticateToken, async (req, res) => {
  try {
    const idOrPhone = decodeURIComponent(req.params.idOrPhone.trim());
    const { phone, firstName, lastName } = req.body;

    if (!phone || !phone.trim()) {
      return res.status(400).json({ error: 'A valid 10-digit mobile phone number is required to register.' });
    }

    const phoneCheck = normalizeIndianPhone(phone);
    if (!phoneCheck.valid) {
      return res.status(400).json({ error: phoneCheck.error });
    }
    const cleanPhone = phoneCheck.phone;

    // Find the customer by ID or phone
    const isId = !isNaN(Number(idOrPhone)) && Number(idOrPhone) > 0 && Number(idOrPhone) <= 2147483647;
    const customer = await prisma.customer.findFirst({
      where: {
        OR: [
          ...(isId ? [{ id: Number(idOrPhone) }] : []),
          { phone: idOrPhone }
        ]
      }
    });

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    // Verify customer is currently an unregistered walk-in (starts with WALK- or non-standard phone)
    if (!customer.phone.startsWith('WALK-') && customer.phone.length === 10) {
      return res.status(400).json({ 
        error: `This customer is already registered with a verified mobile number (${customer.phone}). Registered phone numbers are strictly immutable.` 
      });
    }

    // Check if new phone is already registered to someone else
    const existingWithPhone = await prisma.customer.findFirst({
      where: {
        AND: [
          { NOT: { id: customer.id } },
          { NOT: { phone: { startsWith: 'WALK-' } } },
          { NOT: { phone: { startsWith: 'QUICK-' } } },
          {
            OR: [
              { phone: cleanPhone },
              { phone: { endsWith: cleanPhone } }
            ]
          }
        ]
      }
    });

    if (existingWithPhone) {
      return res.status(409).json({
        error: `Cannot register: Phone number ${cleanPhone} is already registered to ${existingWithPhone.name} (#CUST-${existingWithPhone.id}). Duplicate phone numbers are strictly prohibited.`,
        existingCustomer: existingWithPhone
      });
    }

    const cleanFirst = (firstName !== undefined && firstName.trim()) ? firstName.trim() : (customer.firstName || customer.name);
    const cleanLast = (lastName !== undefined) ? lastName.trim() : (customer.lastName || '');
    const newFullName = (cleanFirst + (cleanLast ? ' ' + cleanLast : '')).trim();

    const updatedCustomer = await prisma.customer.update({
      where: { id: customer.id },
      data: {
        phone: cleanPhone,
        firstName: cleanFirst,
        lastName: cleanLast,
        name: newFullName
      }
    });

    res.json({
      success: true,
      message: `Customer successfully registered as a permanent member with phone ${cleanPhone}!`,
      customer: updatedCustomer
    });
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(409).json({
        error: 'A customer with this phone number already exists in the database. Duplicate phone numbers are strictly prohibited.'
      });
    }
    res.status(500).json({ error: error.message });
  }
});

// 6. DELETE /api/customers/:phone - Delete customer profile from DB
router.delete('/:phone', authenticateToken, async (req, res) => {
  try {
    const phone = req.params.phone.trim();

    const existing = await prisma.customer.findUnique({
      where: { phone }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    // Check active visit
    const activeVisit = await prisma.visit.findFirst({
      where: { customerId: existing.id, status: 'active' }
    });

    const unpaidCredit = await prisma.creditRecord.findFirst({
      where: { customerId: existing.id, status: 'unpaid' }
    });

    if (activeVisit) {
      return res.status(400).json({
        error: `Cannot delete customer: An active visit is currently in progress. Please complete the visit first.`
      });
    }

    if (unpaidCredit) {
      return res.status(400).json({
        error: `Cannot delete customer: Customer has an outstanding credit balance of ₹${existing.currentCreditDue}. Settle all credit records before deleting.`
      });
    }

    await prisma.customer.delete({
      where: { id: existing.id }
    });

    res.json({ message: `Customer "${existing.name}" deleted successfully` });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Record an advance deposit on a customer's pre-paid wallet (auto-settles any outstanding debt first)
router.post('/:id/advance', authenticateToken, async (req: any, res) => {
  try {
    const customerId = parseInt(req.params.id);
    const { amount, method } = req.body;
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ error: 'Valid advance payment amount is required' });
    }

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    // Step 1: If customer has outstanding Udhar, apply advance to settle debt first!
    const { settledDebt, remainingAdvance } = await applyAdvanceTowardsDebt(
      customerId,
      numAmount,
      method || 'Cash'
    );

    // Step 2: If there is remaining advance, deposit it into customer's advanceBalance
    if (remainingAdvance > 0) {
      await prisma.customer.update({
        where: { id: customerId },
        data: { advanceBalance: { increment: remainingAdvance } }
      });
      await prisma.payment.create({
        data: {
          customerId,
          amount: remainingAdvance,
          method: method || 'Cash',
          type: 'advance_deposit'
        }
      });
    }

    await recalculateCustomerStats(customerId);

    const updated = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true, phone: true, advanceBalance: true, currentCreditDue: true, lifetimeSpend: true, lifetimePaid: true }
    });

    broadcast({ type: 'CUSTOMER_ADVANCE_UPDATE', customer: updated });
    res.json({
      success: true,
      settledDebt,
      depositedToWallet: remainingAdvance,
      customer: updated
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

import { Router } from 'express';
import { prisma } from '../index';
import { authenticateToken, requireAdmin } from '../middleware/auth';
import {
  getIstMonthBounds,
  getIstParts,
  normalizeMonthKey,
  parseIstDateInput,
  round2
} from '../utils/istDate';
import {
  deleteCigarettePurchaseWithRollback,
  isCigaretteCategory,
  syncCigaretteStockItems
} from '../utils/cigaretteStock';

const router = Router();

/**
 * GET /api/cigarettes/brands
 * Staff-safe endpoint returning only active cigarette brand names (no profit/sales analytics).
 */
router.get('/brands', authenticateToken, async (_req: any, res) => {
  try {
    await syncCigaretteStockItems(prisma);
    const stocks = await prisma.cigaretteStock.findMany({
      include: {
        menuItem: {
          select: { id: true, name: true, isActive: true }
        }
      },
      orderBy: { menuItem: { name: 'asc' } }
    });
    const brands = stocks
      .filter((s) => s.menuItem.isActive)
      .map((s) => ({
        menuItemId: s.menuItemId,
        name: s.menuItem.name,
        sticksPerPacket: s.sticksPerPacket
      }));
    res.json({ brands });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load cigarette brands' });
  }
});

/**
 * GET /api/cigarettes/overview?month=YYYY-MM
 * Lists every cigarette brand from MenuItem with live Packets/Loose/Sticks count,
 * monthly sales vs purchase summary, purchase bills, and anti-theft stock movement logs.
 */
router.get('/overview', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const month = normalizeMonthKey(req.query.month);
    const todayIst = getIstParts(new Date()).dateStr;
    const { start: monthStart, end: monthEnd } = getIstMonthBounds(month);

    await syncCigaretteStockItems(prisma);

    const firstOpeningLog = await prisma.cigaretteStockLog.findFirst({
      where: { type: 'OPENING' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { createdAt: true }
    });
    const openingStartedAt = firstOpeningLog?.createdAt || null;
    const effectiveSalesStart = openingStartedAt
      ? openingStartedAt > monthStart
        ? openingStartedAt
        : monthStart
      : null;
    const shouldLoadSales = Boolean(effectiveSalesStart && effectiveSalesStart <= monthEnd);

    const [
      stocks,
      purchases,
      allPurchaseLinesWithCost,
      monthOrders,
      legacySessions,
      recentLogs,
      logsSinceMonthStart
    ] = await Promise.all([
      prisma.cigaretteStock.findMany({
        include: {
          menuItem: {
            select: { id: true, name: true, price: true, category: true, isActive: true }
          }
        },
        orderBy: { menuItem: { name: 'asc' } }
      }),
      prisma.cigarettePurchase.findMany({
        where: { monthKey: month },
        include: { items: true },
        orderBy: [{ purchaseDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.cigarettePurchaseItem.findMany({
        where: {
          purchase: { purchaseDate: { lte: monthEnd } },
          OR: [
            { lineAmount: { gt: 0 } },
            { purchase: { totalAmount: { gt: 0 } } }
          ]
        },
        include: {
          purchase: { select: { id: true, totalAmount: true, purchaseDate: true, items: { select: { id: true } } } }
        },
        orderBy: [{ purchase: { purchaseDate: 'desc' } }, { id: 'desc' }]
      }),
      shouldLoadSales && effectiveSalesStart
        ? prisma.order.findMany({
            where: {
              createdAt: { gte: effectiveSalesStart, lte: monthEnd },
              visit: { status: { in: ['active', 'completed'] } },
              menuItem: { category: { contains: 'cigar', mode: 'insensitive' } }
            },
            include: { menuItem: true }
          })
        : Promise.resolve([]),
      shouldLoadSales && effectiveSalesStart
        ? prisma.legacySession.findMany({
            where: { startTime: { gte: effectiveSalesStart, lte: monthEnd } },
            select: { startTime: true, orders: true }
          })
        : Promise.resolve([]),
      prisma.cigaretteStockLog.findMany({
        take: 40,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          stock: {
            include: {
              menuItem: { select: { id: true, name: true } }
            }
          }
        }
      }),
      prisma.cigaretteStockLog.findMany({
        where: { createdAt: { gte: monthStart } },
        select: { stockId: true, sticksDelta: true, type: true, createdAt: true }
      })
    ]);

    // Group stock log deltas since monthStart per stockId for exact carry-over reconstruction
    const stockDeltasMap = new Map<
      number,
      { deltaSinceStart: number; deltaAfterEnd: number; manualAdjustInMonth: number }
    >();
    for (const log of logsSinceMonthStart) {
      const cur = stockDeltasMap.get(log.stockId) || {
        deltaSinceStart: 0,
        deltaAfterEnd: 0,
        manualAdjustInMonth: 0
      };
      cur.deltaSinceStart += log.sticksDelta;
      if (log.createdAt > monthEnd) {
        cur.deltaAfterEnd += log.sticksDelta;
      } else if (log.type === 'OPENING' || log.type === 'ADJUSTMENT') {
        cur.manualAdjustInMonth += log.sticksDelta;
      }
      stockDeltasMap.set(log.stockId, cur);
    }

    // Map latest known wholesale cost per box/stick per brand as fallback if current month has 0 bills yet
    const lastKnownCostByMenuId = new Map<number, { costPerBox: number; costPerStick: number }>();
    for (const pi of allPurchaseLinesWithCost) {
      if (lastKnownCostByMenuId.has(pi.menuItemId)) continue;
      const effAmount =
        pi.lineAmount && pi.lineAmount > 0
          ? pi.lineAmount
          : pi.purchase.items.length === 1 && pi.purchase.totalAmount > 0
            ? pi.purchase.totalAmount
            : 0;
      if (effAmount > 0 && pi.sticksAdded > 0) {
        const boxes = pi.packetsAdded > 0 ? pi.packetsAdded : pi.sticksAdded / 10;
        lastKnownCostByMenuId.set(pi.menuItemId, {
          costPerBox: round2(effAmount / boxes),
          costPerStick: round2(effAmount / pi.sticksAdded)
        });
      }
    }

    // Aggregate POS sticks sold, today sold & daily breakdown per brand in selected month
    const soldByMenuId = new Map<
      number,
      { sticks: number; revenue: number; todaySticks: number; todayRevenue: number; daily: Map<string, { sticks: number; revenue: number }> }
    >();
    const soldByNameLower = new Map<
      string,
      { sticks: number; revenue: number; todaySticks: number; todayRevenue: number; daily: Map<string, { sticks: number; revenue: number }> }
    >();

    let totalSoldRevenue = 0;
    let totalSticksSold = 0;
    let todaySticksSoldTotal = 0;
    let todayRevenueTotal = 0;

    const recordBrandSale = (
      map: Map<any, { sticks: number; revenue: number; todaySticks: number; todayRevenue: number; daily: Map<string, { sticks: number; revenue: number }> }>,
      key: any,
      dateStr: string,
      qty: number,
      rev: number
    ) => {
      let cur = map.get(key);
      if (!cur) {
        cur = { sticks: 0, revenue: 0, todaySticks: 0, todayRevenue: 0, daily: new Map() };
        map.set(key, cur);
      }
      cur.sticks += qty;
      cur.revenue = round2(cur.revenue + rev);
      if (dateStr === todayIst) {
        cur.todaySticks += qty;
        cur.todayRevenue = round2(cur.todayRevenue + rev);
      }
      const d = cur.daily.get(dateStr) || { sticks: 0, revenue: 0 };
      d.sticks += qty;
      d.revenue = round2(d.revenue + rev);
      cur.daily.set(dateStr, d);
    };

    for (const o of monthOrders) {
      const qty = Number(o.quantity) || 0;
      const rev = (Number(o.price) || 0) * qty;
      const dateStr = getIstParts(o.createdAt).dateStr;
      totalSoldRevenue += rev;
      totalSticksSold += qty;
      if (dateStr === todayIst) {
        todaySticksSoldTotal += qty;
        todayRevenueTotal += rev;
      }
      recordBrandSale(soldByMenuId, o.menuItemId, dateStr, qty, rev);
    }

    for (const ls of legacySessions) {
      const orders = Array.isArray(ls.orders) ? (ls.orders as any[]) : [];
      const dateStr = getIstParts(ls.startTime).dateStr;
      for (const o of orders) {
        if (!isCigaretteCategory(o.category)) continue;
        const qty = Number(o.quantity) || 1;
        const rev = (Number(o.price) || 0) * qty;
        totalSoldRevenue += rev;
        totalSticksSold += qty;
        if (dateStr === todayIst) {
          todaySticksSoldTotal += qty;
          todayRevenueTotal += rev;
        }
        const key = String(o.name || '').trim().toLowerCase();
        recordBrandSale(soldByNameLower, key, dateStr, qty, rev);
      }
    }

    // Aggregate boxes, sticks & amount purchased per brand in selected month
    const purchasedByMenuId = new Map<number, { boxes: number; sticks: number; amount: number }>();
    let totalPurchasedAmount = 0;
    let totalPurchasedSticks = 0;
    let totalPurchasedBoxes = 0;

    for (const p of purchases) {
      totalPurchasedAmount += Number(p.totalAmount) || 0;
      for (const item of p.items) {
        const effAmt =
          item.lineAmount && item.lineAmount > 0
            ? Number(item.lineAmount)
            : p.items.length === 1
              ? Number(p.totalAmount) || 0
              : 0;
        const cur = purchasedByMenuId.get(item.menuItemId) || { boxes: 0, sticks: 0, amount: 0 };
        cur.boxes += item.packetsAdded || 0;
        cur.sticks += item.sticksAdded || 0;
        cur.amount = round2(cur.amount + effAmt);
        purchasedByMenuId.set(item.menuItemId, cur);

        totalPurchasedBoxes += item.packetsAdded || 0;
        totalPurchasedSticks += item.sticksAdded || 0;
      }
    }

    let totalPackets = 0;
    let totalLooseSticks = 0;
    let totalSticks = 0;
    let totalOpeningSticks = 0;
    let totalOpeningBoxes = 0;
    let totalOpeningLoose = 0;
    let totalClosingSticks = 0;
    let totalClosingBoxes = 0;
    let totalClosingLoose = 0;
    let totalRemainingSaleValue = 0;
    let totalRemainingCostValue = 0;
    let totalActualEarnedProfit = 0;
    let totalExpectedBatchProfit = 0;
    const allDatesAggMap = new Map<string, { sticks: number; revenue: number }>();

    const activeStocks = stocks.filter((s) => s.menuItem.isActive);

    const formattedStocks = activeStocks.map((s) => {
      const perPacket = Math.max(1, s.sticksPerPacket || 10);
      const packets = Math.floor(s.totalSticks / perPacket);
      const looseSticks = s.totalSticks % perPacket;
      const sellPerStick = Number(s.menuItem.price) || 0;
      const sellPerBox = round2(sellPerStick * perPacket);

      const dInfo = stockDeltasMap.get(s.id) || {
        deltaSinceStart: 0,
        deltaAfterEnd: 0,
        manualAdjustInMonth: 0
      };
      const openingSticks = Math.max(0, s.totalSticks - dInfo.deltaSinceStart);
      const openingBoxes = Math.floor(openingSticks / perPacket);
      const openingLoose = openingSticks % perPacket;

      const closingSticks = Math.max(0, s.totalSticks - dInfo.deltaAfterEnd);
      const closingBoxes = Math.floor(closingSticks / perPacket);
      const closingLoose = closingSticks % perPacket;

      totalPackets += packets;
      totalLooseSticks += looseSticks;
      totalSticks += s.totalSticks;
      totalOpeningSticks += openingSticks;
      totalOpeningBoxes += openingBoxes;
      totalOpeningLoose += openingLoose;
      totalClosingSticks += closingSticks;
      totalClosingBoxes += closingBoxes;
      totalClosingLoose += closingLoose;

      const byId = soldByMenuId.get(s.menuItemId);
      const byName = soldByNameLower.get(s.menuItem.name.trim().toLowerCase());
      const soldThisMonth = (byId?.sticks || 0) + (byName?.sticks || 0);
      const revenueThisMonth = round2((byId?.revenue || 0) + (byName?.revenue || 0));
      const todaySticksSold = (byId?.todaySticks || 0) + (byName?.todaySticks || 0);
      const todayRevenue = round2((byId?.todayRevenue || 0) + (byName?.todayRevenue || 0));

      // Merge daily sales map
      const dailyMap = new Map<string, { sticks: number; revenue: number }>();
      for (const src of [byId?.daily, byName?.daily]) {
        if (!src) continue;
        for (const [dKey, dVal] of src.entries()) {
          const cur = dailyMap.get(dKey) || { sticks: 0, revenue: 0 };
          cur.sticks += dVal.sticks;
          cur.revenue = round2(cur.revenue + dVal.revenue);
          dailyMap.set(dKey, cur);

          const globalCur = allDatesAggMap.get(dKey) || { sticks: 0, revenue: 0 };
          globalCur.sticks += dVal.sticks;
          globalCur.revenue = round2(globalCur.revenue + dVal.revenue);
          allDatesAggMap.set(dKey, globalCur);
        }
      }
      const dailySales = Array.from(dailyMap.entries())
        .map(([date, val]) => ({ date, sticks: val.sticks, revenue: val.revenue }))
        .sort((a, b) => b.date.localeCompare(a.date));

      const bought = purchasedByMenuId.get(s.menuItemId) || { boxes: 0, sticks: 0, amount: 0 };
      const fallbackCost = lastKnownCostByMenuId.get(s.menuItemId);

      let costPerBox: number | null = null;
      let costPerStick: number | null = null;
      let costSource: 'month' | 'last_purchase' | 'opening' | 'none' = 'none';

      if (bought.amount > 0 && bought.sticks > 0) {
        costPerStick = round2(bought.amount / bought.sticks);
        costPerBox = round2(bought.boxes > 0 ? bought.amount / bought.boxes : costPerStick * perPacket);
        costSource = 'month';
      } else if (fallbackCost) {
        costPerBox = fallbackCost.costPerBox;
        costPerStick = fallbackCost.costPerStick;
        costSource = 'last_purchase';
      } else if (s.openingCostPerBox && s.openingCostPerBox > 0) {
        costPerBox = round2(s.openingCostPerBox);
        costPerStick = round2(s.openingCostPerBox / perPacket);
        costSource = 'opening';
      }

      const marginPerBox = costPerBox !== null ? round2(sellPerBox - costPerBox) : null;
      const marginPerStick = costPerStick !== null ? round2(sellPerStick - costPerStick) : null;
      const marginPercentOnCost =
        costPerBox !== null && costPerBox > 0 && marginPerBox !== null
          ? round2((marginPerBox / costPerBox) * 100)
          : null;

      // For month-end remaining stock valuation, use closingSticks for that month
      const remainingSaleValue = round2(closingSticks * sellPerStick);
      const remainingCostValue = costPerStick !== null ? round2(closingSticks * costPerStick) : 0;
      totalRemainingSaleValue += remainingSaleValue;
      totalRemainingCostValue += remainingCostValue;

      const totalAvailableSticks = Math.max(0, openingSticks + bought.sticks + dInfo.manualAdjustInMonth);
      const totalAvailableBoxes = Math.floor(totalAvailableSticks / perPacket);
      const totalAvailableLoose = totalAvailableSticks % perPacket;

      const soldCost = costPerStick !== null ? round2(soldThisMonth * costPerStick) : null;
      const actualEarnedProfit = soldCost !== null ? round2(revenueThisMonth - soldCost) : null;
      const cashNetProfit = round2(revenueThisMonth - bought.amount);

      const expectedBatchSales = bought.sticks > 0 ? round2(bought.sticks * sellPerStick) : null;
      const expectedBatchProfit =
        bought.amount > 0 && expectedBatchSales !== null
          ? round2(expectedBatchSales - bought.amount)
          : null;
      const expectedRemainingProfit =
        costPerStick !== null ? round2(remainingSaleValue - remainingCostValue) : null;

      if (actualEarnedProfit !== null) totalActualEarnedProfit += actualEarnedProfit;
      if (expectedBatchProfit !== null) totalExpectedBatchProfit += expectedBatchProfit;

      return {
        id: s.id,
        menuItemId: s.menuItemId,
        name: s.menuItem.name,
        price: sellPerStick,
        sticksPerPacket: perPacket,
        sellPerBox,
        totalSticks: s.totalSticks,
        packets,
        looseSticks,
        openingSticks,
        openingBoxes,
        openingLoose,
        closingSticks,
        closingBoxes,
        closingLoose,
        manualAdjustInMonth: dInfo.manualAdjustInMonth,
        totalAvailableSticks,
        totalAvailableBoxes,
        totalAvailableLoose,
        remainingSaleValue,
        remainingCostValue,
        boughtBoxes: bought.boxes,
        boughtSticks: bought.sticks,
        boughtAmount: bought.amount,
        costPerBox,
        costPerStick,
        openingCostPerBox: s.openingCostPerBox,
        costSource,
        marginPerBox,
        marginPerStick,
        marginPercentOnCost,
        todaySticksSold,
        todayRevenue,
        soldThisMonth,
        revenueThisMonth,
        actualEarnedProfit,
        cashNetProfit,
        expectedBatchSales,
        expectedBatchProfit,
        expectedRemainingProfit,
        dailySales,
        purchasedThisMonthSticks: bought.sticks,
        updatedAt: s.updatedAt
      };
    });

    const profit = round2(totalSoldRevenue - totalPurchasedAmount);
    const profitPercentOnCost =
      totalPurchasedAmount > 0 ? round2((profit / totalPurchasedAmount) * 100) : null;

    const dailyTotals = Array.from(allDatesAggMap.entries())
      .map(([date, val]) => ({ date, sticks: val.sticks, revenue: val.revenue }))
      .sort((a, b) => b.date.localeCompare(a.date));

    res.json({
      month,
      todayIst,
      openingStartedAt,
      stocks: formattedStocks,
      dailyTotals,
      totals: {
        totalBrands: formattedStocks.length,
        totalPackets,
        totalLooseSticks,
        totalSticks,
        totalOpeningBoxes,
        totalOpeningLoose,
        totalOpeningSticks,
        totalClosingBoxes,
        totalClosingLoose,
        totalClosingSticks,
        totalRemainingSaleValue: round2(totalRemainingSaleValue),
        totalRemainingCostValue: round2(totalRemainingCostValue),
        todaySticksSold: todaySticksSoldTotal,
        todayRevenue: round2(todayRevenueTotal),
        totalPurchasedBoxes,
        totalPurchasedAmount: round2(totalPurchasedAmount),
        totalPurchasedSticks,
        totalSoldRevenue: round2(totalSoldRevenue),
        totalSticksSold,
        totalActualEarnedProfit: round2(totalActualEarnedProfit),
        totalCashNetProfit: profit,
        totalExpectedBatchProfit: round2(totalExpectedBatchProfit),
        profit,
        profitPercentOnCost
      },
      purchases: purchases.map((p) => ({
        id: p.id,
        purchaseDate: p.purchaseDate,
        monthKey: p.monthKey,
        totalAmount: p.totalAmount,
        paymentMethod: p.paymentMethod,
        hasBillPhoto: Boolean(p.billPhoto),
        note: p.note,
        recordedBy: p.recordedBy,
        items: p.items
      })),
      recentLogs: recentLogs.map((l) => ({
        id: l.id,
        menuItemId: l.stock.menuItem.id,
        itemName: l.stock.menuItem.name,
        type: l.type,
        sticksDelta: l.sticksDelta,
        sticksBefore: l.sticksBefore,
        sticksAfter: l.sticksAfter,
        note: l.note,
        recordedBy: l.recordedBy,
        createdAt: l.createdAt
      }))
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load cigarette stock overview' });
  }
});

/**
 * GET /api/cigarettes/daily?date=YYYY-MM-DD
 * Exact per-brand sales for any single calendar date (Today, Yesterday, Day Before Yesterday, etc.)
 * even across month boundaries.
 */
router.get('/daily', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : getIstParts(new Date()).dateStr;

    const dayStart = new Date(`${dateStr}T00:00:00+05:30`);
    const dayEnd = new Date(`${dateStr}T23:59:59.999+05:30`);

    const firstOpeningLog = await prisma.cigaretteStockLog.findFirst({
      where: { type: 'OPENING' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { createdAt: true }
    });
    const openingStartedAt = firstOpeningLog?.createdAt || null;
    const effectiveDayStart = openingStartedAt
      ? openingStartedAt > dayStart
        ? openingStartedAt
        : dayStart
      : null;
    const shouldLoadDailySales = Boolean(effectiveDayStart && effectiveDayStart <= dayEnd);

    const [orders, legacySessions, stocks, costLines] = await Promise.all([
      shouldLoadDailySales && effectiveDayStart
        ? prisma.order.findMany({
            where: {
              createdAt: { gte: effectiveDayStart, lte: dayEnd },
              visit: { status: { in: ['active', 'completed'] } },
              menuItem: { category: { contains: 'cigar', mode: 'insensitive' } }
            },
            include: { menuItem: { select: { id: true, name: true, price: true } } }
          })
        : Promise.resolve([]),
      shouldLoadDailySales && effectiveDayStart
        ? prisma.legacySession.findMany({
            where: { startTime: { gte: effectiveDayStart, lte: dayEnd } },
            select: { orders: true }
          })
        : Promise.resolve([]),
      prisma.cigaretteStock.findMany({
        include: { menuItem: { select: { id: true, name: true, price: true } } }
      }),
      prisma.cigarettePurchaseItem.findMany({
        where: {
          purchase: { purchaseDate: { lte: dayEnd } },
          OR: [{ lineAmount: { gt: 0 } }, { purchase: { totalAmount: { gt: 0 } } }]
        },
        include: { purchase: { select: { totalAmount: true, items: { select: { id: true } } } } },
        orderBy: [{ purchase: { purchaseDate: 'desc' } }, { id: 'desc' }]
      })
    ]);

    const costPerStickByMenuId = new Map<number, number>();
    for (const pi of costLines) {
      if (costPerStickByMenuId.has(pi.menuItemId)) continue;
      const amt =
        pi.lineAmount && pi.lineAmount > 0
          ? pi.lineAmount
          : pi.purchase.items.length === 1 && pi.purchase.totalAmount > 0
            ? pi.purchase.totalAmount
            : 0;
      if (amt > 0 && pi.sticksAdded > 0) {
        costPerStickByMenuId.set(pi.menuItemId, round2(amt / pi.sticksAdded));
      }
    }

    const stockByMenuId = new Map(stocks.map((s) => [s.menuItemId, s]));
    const stockByName = new Map(stocks.map((s) => [s.menuItem.name.trim().toLowerCase(), s]));

    for (const s of stocks) {
      if (!costPerStickByMenuId.has(s.menuItemId) && s.openingCostPerBox && s.openingCostPerBox > 0) {
        costPerStickByMenuId.set(
          s.menuItemId,
          round2(s.openingCostPerBox / Math.max(1, s.sticksPerPacket || 10))
        );
      }
    }

    const brandMap = new Map<
      string,
      { menuItemId: number | null; name: string; price: number; sticks: number; revenue: number; estCost: number | null; estProfit: number | null }
    >();

    let totalSticks = 0;
    let totalRevenue = 0;

    const addSale = (menuItemId: number | null, name: string, price: number, qty: number, rev: number) => {
      totalSticks += qty;
      totalRevenue += rev;
      const key = menuItemId ? `id:${menuItemId}` : `name:${name.toLowerCase()}`;
      const matchedStock = menuItemId ? stockByMenuId.get(menuItemId) : stockByName.get(name.toLowerCase());
      const effId = menuItemId || matchedStock?.menuItemId || null;
      const cStick = effId ? costPerStickByMenuId.get(effId) ?? null : null;

      const cur = brandMap.get(key) || {
        menuItemId: effId,
        name,
        price,
        sticks: 0,
        revenue: 0,
        estCost: cStick !== null ? 0 : null,
        estProfit: cStick !== null ? 0 : null
      };
      cur.sticks += qty;
      cur.revenue = round2(cur.revenue + rev);
      if (cStick !== null) {
        const nextCost = round2(cur.sticks * cStick);
        cur.estCost = nextCost;
        cur.estProfit = round2(cur.revenue - nextCost);
      }
      brandMap.set(key, cur);
    };

    for (const o of orders) {
      const qty = Number(o.quantity) || 0;
      const rev = (Number(o.price) || 0) * qty;
      addSale(o.menuItemId, o.menuItem?.name || 'Cigarette', o.price, qty, rev);
    }

    for (const ls of legacySessions) {
      const lsOrders = Array.isArray(ls.orders) ? (ls.orders as any[]) : [];
      for (const o of lsOrders) {
        if (!isCigaretteCategory(o.category)) continue;
        const qty = Number(o.quantity) || 1;
        const rev = (Number(o.price) || 0) * qty;
        addSale(null, String(o.name || 'Cigarette').trim(), Number(o.price) || 0, qty, rev);
      }
    }

    const items = Array.from(brandMap.values()).sort((a, b) => b.sticks - a.sticks || b.revenue - a.revenue);
    const totalProfit = round2(items.reduce((sum, i) => sum + (i.estProfit ?? 0), 0));

    res.json({
      date: dateStr,
      openingStartedAt,
      totalSticks,
      totalRevenue: round2(totalRevenue),
      totalProfit,
      items
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load daily cigarette sales' });
  }
});

/**
 * POST /api/cigarettes/stock/:menuItemId/adjust
 * Set exact physical stock or adjust sticksPerPacket for one cigarette brand (Opening / Audit).
 */
router.post('/stock/:menuItemId/adjust', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const menuItemId = parseInt(req.params.menuItemId, 10);
    if (isNaN(menuItemId)) return res.status(400).json({ error: 'Invalid menuItemId' });

    const { packets, looseSticks, sticksPerPacket, mode, note } = req.body;

    const menuItem = await prisma.menuItem.findUnique({ where: { id: menuItemId } });
    if (!menuItem || !isCigaretteCategory(menuItem.category)) {
      return res.status(404).json({ error: 'Cigarette menu item not found' });
    }

    const existing = await prisma.cigaretteStock.upsert({
      where: { menuItemId },
      create: { menuItemId, sticksPerPacket: 10, totalSticks: 0 },
      update: {}
    });

    const perPacket =
      sticksPerPacket !== undefined
        ? Math.max(1, parseInt(String(sticksPerPacket), 10) || existing.sticksPerPacket)
        : existing.sticksPerPacket;

    const pktNum = Math.max(0, parseInt(String(packets ?? 0), 10) || 0);
    const looseNum = Math.max(0, parseInt(String(looseSticks ?? 0), 10) || 0);
    const enteredSticks = pktNum * perPacket + looseNum;

    const sticksBefore = existing.totalSticks;
    const sticksAfter = mode === 'add' ? sticksBefore + enteredSticks : enteredSticks;
    const delta = sticksAfter - sticksBefore;

    const updated = await prisma.$transaction(async (tx) => {
      const s = await tx.cigaretteStock.update({
        where: { id: existing.id },
        data: {
          sticksPerPacket: perPacket,
          totalSticks: sticksAfter
        }
      });

      if (delta !== 0) {
        await tx.cigaretteStockLog.create({
          data: {
            stockId: existing.id,
            type: mode === 'add' || sticksBefore === 0 ? 'OPENING' : 'ADJUSTMENT',
            sticksDelta: delta,
            sticksBefore,
            sticksAfter,
            packetsEntered: pktNum,
            looseEntered: looseNum,
            note: typeof note === 'string' && note.trim() ? note.trim() : 'Manual stock update',
            recordedBy: req.user?.username || 'admin'
          }
        });
      }

      return s;
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update cigarette stock' });
  }
});

/**
 * POST /api/cigarettes/stock/bulk-set
 * Bulk save opening / physical stock count across multiple brands at once (e.g., Dec 15 setup).
 */
router.post('/stock/bulk-set', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const entries = Array.isArray(req.body.entries) ? req.body.entries : [];
    if (entries.length === 0) {
      return res.status(400).json({ error: 'No stock rows submitted.' });
    }

    const updatedCount = await prisma.$transaction(async (tx) => {
      const existingOpeningLog = await tx.cigaretteStockLog.findFirst({
        where: { type: 'OPENING' },
        select: { id: true }
      });
      let openingMarkerSaved = Boolean(existingOpeningLog);
      let firstTouchedStock: { id: number; totalSticks: number; pktNum: number; looseNum: number } | null = null;
      let changes = 0;
      for (const row of entries) {
        const menuItemId = parseInt(String(row.menuItemId), 10);
        if (isNaN(menuItemId) || menuItemId <= 0) continue;

        const existing = await tx.cigaretteStock.upsert({
          where: { menuItemId },
          create: { menuItemId, sticksPerPacket: 10, totalSticks: 0 },
          update: {}
        });

        const perPacket =
          row.sticksPerPacket !== undefined
            ? Math.max(1, parseInt(String(row.sticksPerPacket), 10) || existing.sticksPerPacket)
            : existing.sticksPerPacket;
        const pktNum = Math.max(0, parseInt(String(row.packets ?? 0), 10) || 0);
        const looseNum = Math.max(0, parseInt(String(row.looseSticks ?? 0), 10) || 0);
        const targetSticks = pktNum * perPacket + looseNum;
        const parsedPurchaseAmt = parseFloat(String(row.purchaseAmount ?? 0));
        const nextOpeningCostPerBox =
          !isNaN(parsedPurchaseAmt) && parsedPurchaseAmt > 0 && targetSticks > 0
            ? round2(parsedPurchaseAmt / (targetSticks / perPacket))
            : existing.openingCostPerBox;

        if (!firstTouchedStock) {
          firstTouchedStock = { id: existing.id, totalSticks: targetSticks, pktNum, looseNum };
        }

        const before = existing.totalSticks;
        if (
          targetSticks === before &&
          perPacket === existing.sticksPerPacket &&
          nextOpeningCostPerBox === existing.openingCostPerBox
        ) {
          continue;
        }

        await tx.cigaretteStock.update({
          where: { id: existing.id },
          data: {
            sticksPerPacket: perPacket,
            totalSticks: targetSticks,
            ...(nextOpeningCostPerBox !== null ? { openingCostPerBox: nextOpeningCostPerBox } : {})
          }
        });

        const delta = targetSticks - before;
        if (delta !== 0) {
          const isInitialOpening = !openingMarkerSaved || before === 0;
          const costNote =
            !isNaN(parsedPurchaseAmt) && parsedPurchaseAmt > 0 && nextOpeningCostPerBox
              ? ` • Purchase ₹${round2(parsedPurchaseAmt)} (₹${nextOpeningCostPerBox}/box)`
              : '';
          await tx.cigaretteStockLog.create({
            data: {
              stockId: existing.id,
              type: isInitialOpening ? 'OPENING' : 'ADJUSTMENT',
              sticksDelta: delta,
              sticksBefore: before,
              sticksAfter: targetSticks,
              packetsEntered: pktNum,
              looseEntered: looseNum,
              note: `${isInitialOpening ? 'Opening stock added' : 'Physical count update'}${costNote}`,
              recordedBy: req.user?.username || 'admin'
            }
          });
          if (isInitialOpening) {
            openingMarkerSaved = true;
          }
        }

        changes++;
      }

      if (!openingMarkerSaved && firstTouchedStock) {
        await tx.cigaretteStockLog.create({
          data: {
            stockId: firstTouchedStock.id,
            type: 'OPENING',
            sticksDelta: 0,
            sticksBefore: firstTouchedStock.totalSticks,
            sticksAfter: firstTouchedStock.totalSticks,
            packetsEntered: firstTouchedStock.pktNum,
            looseEntered: firstTouchedStock.looseNum,
            note: 'Opening stock baseline configured',
            recordedBy: req.user?.username || 'admin'
          }
        });
      }

      return changes;
    });

    res.json({ updatedCount });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to save bulk stock' });
  }
});

/**
 * POST /api/cigarettes/purchases
 * Record a multi-brand wholesale cigarette purchase bill + bill photo,
 * add stock to each cigarette brand, and log one synced Cigarettes expense entry.
 * Accessible to both Admin and Staff.
 */
router.post('/purchases', authenticateToken, async (req: any, res) => {
  try {
    const { purchaseDate, totalAmount, paymentMethod, billPhoto, note, items } = req.body;

    const rawItems = Array.isArray(items) ? items : [];
    const normalizedItems = rawItems
      .map((i: any) => {
        const amt = parseFloat(String(i.lineAmount ?? i.amount ?? 0));
        return {
          menuItemId: parseInt(String(i.menuItemId), 10),
          packetsAdded: Math.max(0, parseInt(String(i.packetsAdded ?? i.packets ?? 0), 10) || 0),
          looseAdded: Math.max(0, parseInt(String(i.looseAdded ?? i.looseSticks ?? 0), 10) || 0),
          lineAmount: !isNaN(amt) && amt > 0 ? round2(amt) : 0
        };
      })
      .filter((i: any) => !isNaN(i.menuItemId) && (i.packetsAdded > 0 || i.looseAdded > 0));

    if (normalizedItems.length === 0) {
      return res.status(400).json({
        error: 'Please add at least one cigarette brand with boxes quantity.'
      });
    }

    const itemsSum = round2(
      normalizedItems.reduce((sum: number, i: any) => sum + (i.lineAmount || 0), 0)
    );
    const providedTotal = parseFloat(String(totalAmount ?? ''));
    const parsedTotal =
      !isNaN(providedTotal) && providedTotal > 0 ? round2(providedTotal) : itemsSum;

    if (isNaN(parsedTotal) || parsedTotal <= 0) {
      return res.status(400).json({ error: 'Please enter brand amount(s) or total bill amount greater than ₹0.' });
    }

    if (typeof billPhoto === 'string' && billPhoto.length > 4 * 1024 * 1024) {
      return res.status(400).json({ error: 'Bill photo is too large (max ~3 MB).' });
    }

    const finalDate = parseIstDateInput(purchaseDate);
    const monthKey = normalizeMonthKey(req.body.monthKey, finalDate);
    const finalMethod =
      typeof paymentMethod === 'string' && paymentMethod.trim()
        ? paymentMethod.trim()
        : 'Drawer Cash';
    const recordedBy = req.user?.username || 'admin';

    const menuIds = Array.from(new Set(normalizedItems.map((i: any) => i.menuItemId)));
    const menuItems = await prisma.menuItem.findMany({
      where: { id: { in: menuIds } },
      select: { id: true, name: true, category: true }
    });
    const menuMap = new Map(menuItems.map((m) => [m.id, m]));

    for (const item of normalizedItems) {
      const m = menuMap.get(item.menuItemId);
      if (!m || !isCigaretteCategory(m.category)) {
        return res.status(400).json({ error: `Invalid cigarette item ID: ${item.menuItemId}` });
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const purchase = await tx.cigarettePurchase.create({
        data: {
          purchaseDate: finalDate,
          monthKey,
          totalAmount: round2(parsedTotal),
          paymentMethod: finalMethod,
          billPhoto: typeof billPhoto === 'string' && billPhoto.startsWith('data:image/') ? billPhoto : null,
          note: typeof note === 'string' && note.trim() ? note.trim() : null,
          recordedBy
        }
      });

      const lineSummaries: string[] = [];
      let totalPacketsInBill = 0;

      for (const item of normalizedItems) {
        const menu = menuMap.get(item.menuItemId)!;
        const stock = await tx.cigaretteStock.upsert({
          where: { menuItemId: menu.id },
          create: { menuItemId: menu.id, sticksPerPacket: 10, totalSticks: 0 },
          update: {}
        });

        const perPacket = Math.max(1, stock.sticksPerPacket || 10);
        const sticksAdded = item.packetsAdded * perPacket + item.looseAdded;
        const sticksBefore = stock.totalSticks;
        const sticksAfter = sticksBefore + sticksAdded;

        totalPacketsInBill += item.packetsAdded;

        await tx.cigaretteStock.update({
          where: { id: stock.id },
          data: { totalSticks: sticksAfter }
        });

        await tx.cigarettePurchaseItem.create({
          data: {
            purchaseId: purchase.id,
            menuItemId: menu.id,
            itemName: menu.name,
            packetsAdded: item.packetsAdded,
            looseAdded: item.looseAdded,
            sticksAdded,
            lineAmount: item.lineAmount > 0 ? item.lineAmount : null
          }
        });

        await tx.cigaretteStockLog.create({
          data: {
            stockId: stock.id,
            type: 'PURCHASE',
            sticksDelta: sticksAdded,
            sticksBefore,
            sticksAfter,
            packetsEntered: item.packetsAdded,
            looseEntered: item.looseAdded,
            note: `Purchase bill #${purchase.id}${purchase.note ? ` (${purchase.note})` : ''}`,
            recordedBy
          }
        });

        const qtyLabel =
          item.packetsAdded > 0 && item.looseAdded > 0
            ? `${item.packetsAdded}pkt+${item.looseAdded}`
            : item.packetsAdded > 0
              ? `${item.packetsAdded}pkt`
              : `${item.looseAdded}stk`;
        const amtSuffix = item.lineAmount > 0 ? ` ₹${item.lineAmount}` : '';
        lineSummaries.push(`${menu.name} (${qtyLabel}${amtSuffix})`);
      }

      await tx.businessExpense.create({
        data: {
          title: 'Cigarettes Stock',
          scope: 'daily',
          category: 'Cigarettes',
          quantity: totalPacketsInBill > 0 ? `${totalPacketsInBill} packets` : `${normalizedItems.length} items`,
          amount: round2(parsedTotal),
          expenseDate: finalDate,
          monthKey,
          paymentMethod: finalMethod,
          note: `${lineSummaries.join(', ')}${purchase.note ? ` — ${purchase.note}` : ''}`.slice(0, 240),
          recordedBy,
          cigarettePurchaseId: purchase.id
        }
      });

      return tx.cigarettePurchase.findUnique({
        where: { id: purchase.id },
        include: { items: true }
      });
    });

    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to save cigarette purchase' });
  }
});

/**
 * GET /api/cigarettes/purchases/:id/photo
 * Fetch the uploaded bill photo for a specific cigarette purchase bill (Admin only).
 */
router.get('/purchases/:id/photo', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid purchase ID' });

    const purchase = await prisma.cigarettePurchase.findUnique({
      where: { id },
      select: { id: true, billPhoto: true, purchaseDate: true, totalAmount: true }
    });
    if (!purchase || !purchase.billPhoto) {
      return res.status(404).json({ error: 'Bill photo not found' });
    }

    res.json(purchase);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load bill photo' });
  }
});

/**
 * DELETE /api/cigarettes/purchases/:id
 * Reverse added sticks, remove linked BusinessExpense, and delete CigarettePurchase (Admin only).
 */
router.delete('/purchases/:id', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid purchase ID' });

    const deleted = await prisma.$transaction((tx) =>
      deleteCigarettePurchaseWithRollback(tx, id, req.user?.username || 'admin')
    );
    if (!deleted) {
      return res.status(404).json({ error: 'Cigarette purchase not found' });
    }

    res.json({ deleted: true, id });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete cigarette purchase' });
  }
});

export default router;

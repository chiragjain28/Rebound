import { Router } from 'express';
import { prisma } from '../index';
import { authenticateToken, requireAdmin } from '../middleware/auth';
import {
  getDaysInMonth,
  getIstMonthBounds,
  getIstParts,
  getPreviousMonthKey,
  normalizeMonthKey,
  parseIstDateInput,
  round2
} from '../utils/istDate';
import { deleteCigarettePurchaseWithRollback } from '../utils/cigaretteStock';

const router = Router();

const VALID_SCOPES = ['monthly', 'daily'] as const;

const INTERNAL_WALLET_METHODS = new Set(['advance deposit', 'advance deposit transfer']);
const INTERNAL_PAYMENT_TYPES = new Set(['advance_deduction', 'transferred_to_advance_balance']);

function isUpiMethod(method: string): boolean {
  const m = method.toLowerCase();
  return (
    m.includes('upi') ||
    m.includes('qr') ||
    m.includes('online') ||
    m.includes('gpay') ||
    m.includes('phonepe') ||
    m.includes('paytm')
  );
}

/**
 * GET /api/expenses/entry-meta
 * Staff-safe endpoint returning only saved category names for the Add Expense dropdown.
 */
router.get('/entry-meta', authenticateToken, async (_req: any, res) => {
  try {
    const distinctCategories = await prisma.businessExpense.findMany({
      select: { scope: true, category: true },
      distinct: ['scope', 'category'],
      orderBy: { category: 'asc' }
    });
    const daily = Array.from(
      new Set(
        distinctCategories
          .filter(
            (c) =>
              c.scope === 'daily' &&
              c.category.trim() &&
              !c.category.trim().toLowerCase().includes('cigar')
          )
          .map((c) => c.category.trim())
      )
    );
    const monthly = Array.from(
      new Set(
        distinctCategories
          .filter((c) => c.scope === 'monthly' && c.category.trim())
          .map((c) => c.category.trim())
      )
    );
    res.json({ savedCategories: { daily, monthly } });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load expense categories' });
  }
});

/**
 * GET /api/expenses/report?month=YYYY-MM
 * Full monthly Expenditure, Sales, Cigarette Margin & Net Profit/Loss report (Admin only).
 */
router.get('/report', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const month = normalizeMonthKey(req.query.month);
    const prevMonth = getPreviousMonthKey(month);
    const { start: monthStart, end: monthEnd } = getIstMonthBounds(month);
    const nowIst = getIstParts(new Date());
    const currentMonthKey = nowIst.monthKey;
    const isMonthComplete = month < currentMonthKey;
    const daysInMonth = getDaysInMonth(month);
    const daysElapsed =
      month < currentMonthKey
        ? daysInMonth
        : month > currentMonthKey
          ? 0
          : Math.min(daysInMonth, Math.max(1, parseInt(nowIst.day, 10) || 1));

    const [
      expenses,
      completedVisits,
      legacySessions,
      payments,
      staffPayouts,
      prevMonthlyBillsCount,
      distinctCategories,
      cigaretteStocks,
      purchaseItemsUpToEnd,
      stockLogsAfterEnd
    ] = await Promise.all([
      prisma.businessExpense.findMany({
        where: { monthKey: month },
        orderBy: [{ expenseDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.visit.findMany({
        where: {
          status: 'completed',
          startTime: { gte: monthStart, lte: monthEnd }
        },
        include: {
          orders: {
            include: { menuItem: true }
          }
        }
      }),
      prisma.legacySession.findMany({
        where: {
          startTime: { gte: monthStart, lte: monthEnd }
        }
      }),
      prisma.payment.findMany({
        where: {
          createdAt: { gte: monthStart, lte: monthEnd }
        }
      }),
      prisma.employeePayout.findMany({
        where: {
          payoutDate: { gte: monthStart, lte: monthEnd }
        },
        include: {
          employee: {
            select: { id: true, empCode: true, name: true, roleTitle: true }
          }
        },
        orderBy: [{ payoutDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.businessExpense.count({
        where: { monthKey: prevMonth, scope: 'monthly' }
      }),
      prisma.businessExpense.findMany({
        select: { scope: true, category: true },
        distinct: ['scope', 'category'],
        orderBy: { category: 'asc' }
      }),
      prisma.cigaretteStock.findMany({
        include: {
          menuItem: {
            select: { id: true, name: true, price: true }
          }
        }
      }),
      prisma.cigarettePurchaseItem.findMany({
        where: {
          purchase: { purchaseDate: { lte: monthEnd } }
        },
        include: {
          purchase: {
            select: {
              purchaseDate: true,
              totalAmount: true,
              _count: { select: { items: true } }
            }
          }
        },
        orderBy: [{ purchase: { purchaseDate: 'desc' } }, { id: 'desc' }]
      }),
      prisma.cigaretteStockLog.findMany({
        where: { createdAt: { gt: monthEnd } },
        select: { stockId: true, sticksDelta: true }
      })
    ]);

    // 1. Aggregate Sales & Cigarette Sales from completed visits + legacy sessions
    let tableSales = 0;
    let cafeSales = 0;
    let drinksSales = 0;
    let cigarettesSales = 0;
    let otherSales = 0;
    let cigarettesQtySold = 0;
    const cigItemsMap = new Map<
      string,
      { menuItemId: number | null; name: string; quantity: number; revenue: number }
    >();

    const recordOrderItem = (
      categoryRaw: string | null | undefined,
      nameRaw: string | null | undefined,
      price: number,
      quantity: number,
      menuItemId: number | null = null
    ) => {
      const cat = (categoryRaw || '').toLowerCase();
      const qty = Number(quantity) || 0;
      const rev = (Number(price) || 0) * qty;
      if (cat.includes('cafe')) {
        cafeSales += rev;
      } else if (cat.includes('drink') || cat.includes('cold')) {
        drinksSales += rev;
      } else if (cat.includes('cigar')) {
        cigarettesSales += rev;
        cigarettesQtySold += qty;
        const itemName = (nameRaw || 'Cigarette').trim();
        const mapKey = menuItemId ? `id:${menuItemId}` : `name:${itemName.toLowerCase()}`;
        const existing = cigItemsMap.get(mapKey) || {
          menuItemId,
          name: itemName,
          quantity: 0,
          revenue: 0
        };
        existing.quantity += qty;
        existing.revenue = round2(existing.revenue + rev);
        cigItemsMap.set(mapKey, existing);
      } else {
        otherSales += rev;
      }
    };

    for (const v of completedVisits) {
      tableSales += v.tablesTotal || 0;
      for (const o of v.orders) {
        recordOrderItem(o.menuItem?.category, o.menuItem?.name, o.price, o.quantity, o.menuItemId);
      }
      if (v.customAmount) otherSales += v.customAmount;
    }

    for (const ls of legacySessions) {
      tableSales += ls.tablesTotal || 0;
      const orders = Array.isArray(ls.orders) ? (ls.orders as any[]) : [];
      for (const o of orders) {
        recordOrderItem(o.category, o.name, o.price || 0, o.quantity || 1, null);
      }
      if (ls.customAmount) otherSales += ls.customAmount;
    }

    const totalSales = round2(tableSales + cafeSales + drinksSales + cigarettesSales + otherSales);

    // 2. Aggregate Actual Collected Money (Cash vs UPI)
    let cashCollected = 0;
    let upiCollected = 0;
    for (const p of payments) {
      const methodLower = (p.method || '').toLowerCase();
      if (INTERNAL_PAYMENT_TYPES.has(p.type) || INTERNAL_WALLET_METHODS.has(methodLower)) {
        continue;
      }
      if (isUpiMethod(p.method || '')) {
        upiCollected += p.amount || 0;
      } else {
        cashCollected += p.amount || 0;
      }
    }
    const totalCollected = round2(cashCollected + upiCollected);

    // 3. Aggregate Expenses (Manual Monthly + Manual Daily + Auto-included Staff Payouts)
    let monthlyBillsTotal = 0;
    let dailyPurchasesTotal = 0;
    let cigarettesPurchased = 0;
    const categoryTotalsMap = new Map<string, { category: string; scope: string; total: number; count: number }>();

    for (const exp of expenses) {
      const amt = Number(exp.amount) || 0;
      if (exp.scope === 'monthly') monthlyBillsTotal += amt;
      else dailyPurchasesTotal += amt;

      if (exp.category.toLowerCase().includes('cigar')) {
        cigarettesPurchased += amt;
      }

      const key = `${exp.scope}::${exp.category}`;
      const agg = categoryTotalsMap.get(key) || {
        category: exp.category,
        scope: exp.scope,
        total: 0,
        count: 0
      };
      agg.total = round2(agg.total + amt);
      agg.count++;
      categoryTotalsMap.set(key, agg);
    }

    let staffSalaryTotal = 0;
    let staffAdvanceTotal = 0;
    let staffDrawerCashTotal = 0;
    for (const sp of staffPayouts) {
      const amt = Number(sp.amount) || 0;
      if (sp.type === 'salary') staffSalaryTotal += amt;
      else if (sp.type === 'advance') staffAdvanceTotal += amt;
      else if (sp.type === 'drawer_cash') staffDrawerCashTotal += amt;
    }
    const staffExpensesTotal = round2(staffSalaryTotal + staffAdvanceTotal + staffDrawerCashTotal);

    const nonCigDailyPurchasesTotal = round2(Math.max(0, dailyPurchasesTotal - cigarettesPurchased));
    const manualExpensesTotal = round2(monthlyBillsTotal + dailyPurchasesTotal);
    const totalExpenses = round2(manualExpensesTotal + staffExpensesTotal);

    // 4. Final Profit / Loss Calculations (bounded %, never exploding to 35000% on low early-month sales)
    const calcBoundedProfitPct = (net: number, revenue: number, expensesAmt: number): number => {
      if (net >= 0) {
        return revenue > 0 ? round2((net / revenue) * 100) : 0;
      }
      if (expensesAmt > 0) {
        return round2((net / expensesAmt) * 100);
      }
      return revenue > 0 ? -100 : 0;
    };

    const netProfitOnSales = round2(totalSales - totalExpenses);
    const profitPercentOnSales = calcBoundedProfitPct(netProfitOnSales, totalSales, totalExpenses);

    const netCashProfit = round2(totalCollected - totalExpenses);
    const profitPercentOnCollected = calcBoundedProfitPct(netCashProfit, totalCollected, totalExpenses);

    // 5. Cigarettes Profit / Loss (True Monthly COGS Earned Profit + Stock Asset Value + Cashflow)
    const cigarettesSoldRevenue = round2(cigarettesSales);
    const cigarettesCost = round2(cigarettesPurchased);
    const cashNetProfit = round2(cigarettesSoldRevenue - cigarettesCost);

    // Resolve per-stick wholesale cost: in-month weighted avg -> latest purchase up to monthEnd -> openingCostPerBox
    const monthCostAggByMenuId = new Map<number, { amount: number; sticks: number }>();
    const lastKnownCostByMenuId = new Map<number, number>();
    for (const pi of purchaseItemsUpToEnd) {
      const effAmount =
        pi.lineAmount && pi.lineAmount > 0
          ? Number(pi.lineAmount)
          : pi.purchase._count.items === 1 && pi.purchase.totalAmount > 0
            ? Number(pi.purchase.totalAmount)
            : 0;
      if (effAmount <= 0 || pi.sticksAdded <= 0) continue;

      if (!lastKnownCostByMenuId.has(pi.menuItemId)) {
        lastKnownCostByMenuId.set(pi.menuItemId, round2(effAmount / pi.sticksAdded));
      }
      if (pi.purchase.purchaseDate >= monthStart && pi.purchase.purchaseDate <= monthEnd) {
        const cur = monthCostAggByMenuId.get(pi.menuItemId) || { amount: 0, sticks: 0 };
        cur.amount = round2(cur.amount + effAmount);
        cur.sticks += pi.sticksAdded;
        monthCostAggByMenuId.set(pi.menuItemId, cur);
      }
    }

    const deltaAfterEndByStockId = new Map<number, number>();
    for (const log of stockLogsAfterEnd) {
      deltaAfterEndByStockId.set(
        log.stockId,
        (deltaAfterEndByStockId.get(log.stockId) || 0) + log.sticksDelta
      );
    }

    const costPerStickByMenuId = new Map<number, number>();
    const costPerStickByNameLower = new Map<string, number>();
    let remainingStockSticks = 0;
    let remainingStockSaleValue = 0;
    let remainingStockCostValue = 0;

    for (const s of cigaretteStocks) {
      const perPacket = Math.max(1, s.sticksPerPacket || 10);
      const monthAgg = monthCostAggByMenuId.get(s.menuItemId);
      let costPerStick: number | null = null;
      if (monthAgg && monthAgg.amount > 0 && monthAgg.sticks > 0) {
        costPerStick = round2(monthAgg.amount / monthAgg.sticks);
      } else if (lastKnownCostByMenuId.has(s.menuItemId)) {
        costPerStick = lastKnownCostByMenuId.get(s.menuItemId)!;
      } else if (s.openingCostPerBox && s.openingCostPerBox > 0) {
        costPerStick = round2(s.openingCostPerBox / perPacket);
      }

      if (costPerStick !== null) {
        costPerStickByMenuId.set(s.menuItemId, costPerStick);
        costPerStickByNameLower.set(s.menuItem.name.trim().toLowerCase(), costPerStick);
      }

      const afterEndDelta = deltaAfterEndByStockId.get(s.id) || 0;
      const closingSticks = Math.max(0, s.totalSticks - afterEndDelta);
      remainingStockSticks += closingSticks;
      remainingStockSaleValue += closingSticks * (Number(s.menuItem.price) || 0);
      if (costPerStick !== null) {
        remainingStockCostValue += closingSticks * costPerStick;
      }
    }
    remainingStockSaleValue = round2(remainingStockSaleValue);
    remainingStockCostValue = round2(remainingStockCostValue);

    let cogsCost = 0;
    let cogsMatchedRevenue = 0;
    const itemsSoldDetailed = Array.from(cigItemsMap.values())
      .map((item) => {
        const unitCost =
          (item.menuItemId ? costPerStickByMenuId.get(item.menuItemId) : undefined) ??
          costPerStickByNameLower.get(item.name.toLowerCase()) ??
          null;
        const itemCost = unitCost !== null ? round2(unitCost * item.quantity) : null;
        const itemProfit = itemCost !== null ? round2(item.revenue - itemCost) : null;
        if (itemCost !== null) {
          cogsCost += itemCost;
          cogsMatchedRevenue += item.revenue;
        }
        return {
          name: item.name,
          quantity: item.quantity,
          revenue: item.revenue,
          cost: itemCost,
          profit: itemProfit
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    cogsCost = round2(cogsCost);
    cogsMatchedRevenue = round2(cogsMatchedRevenue);
    const hasCogsData = cogsCost > 0;
    const earnedProfit = hasCogsData ? round2(cogsMatchedRevenue - cogsCost) : 0;
    const earnedProfitPercentOnCost =
      cogsCost > 0 ? round2((earnedProfit / cogsCost) * 100) : null;
    const earnedMarginOnSales =
      cogsMatchedRevenue > 0 ? round2((earnedProfit / cogsMatchedRevenue) * 100) : null;

    const cigarettesProfitPercentOnCost =
      cigarettesCost > 0 ? round2((cashNetProfit / cigarettesCost) * 100) : null;
    const cigarettesMarginOnSales =
      cigarettesSoldRevenue > 0 ? round2((cashNetProfit / cigarettesSoldRevenue) * 100) : null;

    // Operating P&L adjusts raw cigarette cash bills to COGS of sticks actually sold (unsold boxes stay in stock)
    const effectiveCigExpense = hasCogsData ? cogsCost : cigarettesCost;
    const operatingExpensesTotal = round2(
      monthlyBillsTotal + nonCigDailyPurchasesTotal + effectiveCigExpense + staffExpensesTotal
    );
    const operatingNetProfit = round2(totalSales - operatingExpensesTotal);
    const operatingProfitPercent = calcBoundedProfitPct(
      operatingNetProfit,
      totalSales,
      operatingExpensesTotal
    );

    const savedDailyCategories = Array.from(
      new Set(
        distinctCategories
          .filter((c) => c.scope === 'daily' && c.category.trim())
          .map((c) => c.category.trim())
      )
    );
    const savedMonthlyCategories = Array.from(
      new Set(
        distinctCategories
          .filter((c) => c.scope === 'monthly' && c.category.trim())
          .map((c) => c.category.trim())
      )
    );

    res.json({
      month,
      previousMonth: prevMonth,
      isMonthComplete,
      daysElapsed,
      daysInMonth,
      canCopyPreviousMonthlyBills:
        monthlyBillsTotal === 0 && prevMonthlyBillsCount > 0,
      savedCategories: {
        daily: savedDailyCategories,
        monthly: savedMonthlyCategories
      },
      expenses,
      staffPayoutSummary: {
        total: staffExpensesTotal,
        salary: round2(staffSalaryTotal),
        advance: round2(staffAdvanceTotal),
        drawerCash: round2(staffDrawerCashTotal),
        count: staffPayouts.length,
        entries: staffPayouts.map((sp) => ({
          id: sp.id,
          empName: sp.employee.name,
          type: sp.type,
          amount: sp.amount,
          paymentMethod: sp.paymentMethod,
          payoutDate: sp.payoutDate,
          note: sp.note
        }))
      },
      sales: {
        totalSales,
        tableSales: round2(tableSales),
        cafeSales: round2(cafeSales),
        drinksSales: round2(drinksSales),
        cigarettesSales: cigarettesSoldRevenue,
        otherSales: round2(otherSales),
        cashCollected: round2(cashCollected),
        upiCollected: round2(upiCollected),
        totalCollected
      },
      summary: {
        monthlyBillsTotal: round2(monthlyBillsTotal),
        dailyPurchasesTotal: round2(dailyPurchasesTotal),
        nonCigDailyPurchasesTotal,
        staffExpensesTotal,
        manualExpensesTotal,
        totalExpenses,
        operatingExpensesTotal,
        operatingNetProfit,
        operatingProfitPercent,
        netProfitOnSales,
        profitPercentOnSales,
        netCashProfit,
        profitPercentOnCollected
      },
      cigarettes: {
        purchasedCost: cigarettesCost,
        soldRevenue: cigarettesSoldRevenue,
        qtySold: cigarettesQtySold,
        cogsCost,
        earnedProfit,
        hasCogsData,
        earnedProfitPercentOnCost,
        earnedMarginOnSales,
        remainingStockSticks,
        remainingStockSaleValue,
        remainingStockCostValue,
        profit: hasCogsData ? earnedProfit : cashNetProfit,
        cashNetProfit,
        profitPercentOnCost: cigarettesProfitPercentOnCost,
        marginOnSales: cigarettesMarginOnSales,
        itemsSold: itemsSoldDetailed
      },
      categoryBreakdown: Array.from(categoryTotalsMap.values()).sort((a, b) => b.total - a.total)
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load monthly expense report' });
  }
});

/**
 * POST /api/expenses
 * Record a Monthly bill or Daily purchase expense (Admin and Staff).
 */
router.post('/', authenticateToken, async (req: any, res) => {
  try {
    const { title, scope, category, quantity, amount, expenseDate, monthKey, paymentMethod, note } = req.body;

    const cleanScope = String(scope || 'daily').trim().toLowerCase();
    if (!(VALID_SCOPES as readonly string[]).includes(cleanScope)) {
      return res.status(400).json({ error: 'Scope must be "monthly" or "daily".' });
    }

    const cleanCategory = typeof category === 'string' && category.trim() ? category.trim() : 'Other';
    const cleanTitle =
      typeof title === 'string' && title.trim() ? title.trim() : cleanCategory;
    const cleanQty =
      quantity !== undefined && quantity !== null && String(quantity).trim()
        ? String(quantity).trim()
        : null;

    const parsedAmount = parseFloat(String(amount));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than ₹0.' });
    }

    const finalDate = parseIstDateInput(expenseDate);
    const finalMonthKey = normalizeMonthKey(monthKey, finalDate);
    const finalMethod =
      typeof paymentMethod === 'string' && paymentMethod.trim()
        ? paymentMethod.trim()
        : 'Drawer Cash';

    const created = await prisma.businessExpense.create({
      data: {
        title: cleanTitle,
        scope: cleanScope,
        category: cleanCategory,
        quantity: cleanQty,
        amount: round2(parsedAmount),
        expenseDate: finalDate,
        monthKey: finalMonthKey,
        paymentMethod: finalMethod,
        note: typeof note === 'string' && note.trim() ? note.trim() : null,
        recordedBy: req.user?.username || 'admin'
      }
    });

    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to record expense' });
  }
});

/**
 * POST /api/expenses/copy-monthly
 * Copy fixed monthly bills from previous month into targetMonth if targetMonth has none yet.
 */
router.post('/copy-monthly', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const targetMonth = normalizeMonthKey(req.body.targetMonth);
    const prevMonth = getPreviousMonthKey(targetMonth);

    const existingCount = await prisma.businessExpense.count({
      where: { monthKey: targetMonth, scope: 'monthly' }
    });
    if (existingCount > 0) {
      return res.status(400).json({
        error: `Monthly bills already exist for ${targetMonth}.`
      });
    }

    const prevBills = await prisma.businessExpense.findMany({
      where: { monthKey: prevMonth, scope: 'monthly' },
      orderBy: { id: 'asc' }
    });
    if (prevBills.length === 0) {
      return res.status(404).json({
        error: `No monthly bills found in ${prevMonth} to copy.`
      });
    }

    const maxDay = getDaysInMonth(targetMonth);
    const created = await prisma.$transaction(
      prevBills.map((bill) => {
        const origDay = parseInt(getIstParts(bill.expenseDate).day, 10) || 1;
        const clampedDay = String(Math.min(origDay, maxDay)).padStart(2, '0');
        return prisma.businessExpense.create({
          data: {
            title: bill.title,
            scope: 'monthly',
            category: bill.category,
            amount: bill.amount,
            expenseDate: new Date(`${targetMonth}-${clampedDay}T12:00:00+05:30`),
            monthKey: targetMonth,
            paymentMethod: bill.paymentMethod,
            note: bill.note,
            recordedBy: req.user?.username || 'admin'
          }
        });
      })
    );

    res.status(201).json({ copied: created.length, entries: created });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to copy monthly bills' });
  }
});

/**
 * PATCH /api/expenses/:id
 * Edit an expense entry (Admin only).
 */
router.patch('/:id', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid expense ID' });

    const existing = await prisma.businessExpense.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Expense entry not found' });

    const { title, scope, category, quantity, amount, expenseDate, paymentMethod, note } = req.body;
    const data: any = {};

    if (typeof title === 'string' && title.trim()) data.title = title.trim();
    if (scope !== undefined) {
      const s = String(scope).trim().toLowerCase();
      if (!(VALID_SCOPES as readonly string[]).includes(s)) {
        return res.status(400).json({ error: 'Invalid scope' });
      }
      data.scope = s;
    }
    if (typeof category === 'string' && category.trim()) data.category = category.trim();
    if (quantity !== undefined) {
      data.quantity = quantity !== null && String(quantity).trim() ? String(quantity).trim() : null;
    }
    if (amount !== undefined) {
      const a = parseFloat(String(amount));
      if (isNaN(a) || a <= 0) {
        return res.status(400).json({ error: 'Amount must be greater than ₹0' });
      }
      data.amount = round2(a);
    }
    if (expenseDate !== undefined) {
      const d = parseIstDateInput(expenseDate);
      data.expenseDate = d;
      data.monthKey = getIstParts(d).monthKey;
    }
    if (typeof paymentMethod === 'string' && paymentMethod.trim()) {
      data.paymentMethod = paymentMethod.trim();
    }
    if (note !== undefined) {
      data.note = typeof note === 'string' && note.trim() ? note.trim() : null;
    }

    const updated = await prisma.businessExpense.update({
      where: { id },
      data
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update expense' });
  }
});

/**
 * DELETE /api/expenses/:id
 * Delete an expense entry (Admin only).
 */
router.delete('/:id', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid expense ID' });

    const existing = await prisma.businessExpense.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Expense entry not found' });

    if (existing.cigarettePurchaseId) {
      await prisma.$transaction((tx) =>
        deleteCigarettePurchaseWithRollback(
          tx,
          existing.cigarettePurchaseId!,
          req.user?.username || 'admin'
        )
      );
    } else {
      await prisma.businessExpense.delete({ where: { id } });
    }
    res.json({ deleted: true, id });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete expense' });
  }
});

export default router;

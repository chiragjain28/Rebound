import { Router } from 'express';
import { prisma } from '../index';
import { authenticateToken, requireAdmin } from '../middleware/auth';

const router = Router();

const VALID_PAYOUT_TYPES = ['salary', 'advance', 'drawer_cash'] as const;
const STAFF_ALLOWED_TYPES = ['drawer_cash'] as const;
const VALID_ATTENDANCE_STATUSES = ['present', 'absent', 'half_day', 'leave'] as const;

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function getIstParts(date: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  return {
    dateStr: `${year}-${month}-${day}`,
    monthKey: `${year}-${month}`
  };
}

function normalizeMonthKey(raw?: unknown, fallbackDate?: Date): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return getIstParts(fallbackDate || new Date()).monthKey;
}

function parsePayoutDate(raw?: unknown): Date {
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    // If YYYY-MM-DD matches today in IST, preserve exact current timestamp so Today analytics includes it immediately;
    // for other calendar dates, anchor at noon IST so date/month never shifts across timezones.
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      if (trimmed === getIstParts(new Date()).dateStr) {
        return new Date();
      }
      const d = new Date(`${trimmed}T12:00:00+05:30`);
      if (!isNaN(d.getTime())) return d;
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function isOwnerOrAdmin(user?: { role?: string }): boolean {
  const role = (user?.role || '').toLowerCase();
  return role === 'owner' || role === 'admin';
}

function getDaysInMonth(monthKey: string): number {
  const [yStr, mStr] = monthKey.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

function getNextMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!y || !m) return getIstParts(new Date()).monthKey;
  const nextM = m === 12 ? 1 : m + 1;
  const nextY = m === 12 ? y + 1 : y;
  return `${nextY}-${String(nextM).padStart(2, '0')}`;
}

function getIstMonthBounds(monthKey: string): { start: Date; end: Date } {
  const days = getDaysInMonth(monthKey);
  const start = new Date(`${monthKey}-01T00:00:00+05:30`);
  const end = new Date(`${monthKey}-${String(days).padStart(2, '0')}T23:59:59.999+05:30`);
  return { start, end };
}

function computeActiveCycleForEmployee(
  empId: number,
  baseMonth: string,
  salaryPayouts: Array<{ empId: number; salaryMonth: string; amount: number; payoutDate: Date }>
) {
  let activeMonth = baseMonth;
  let previousSettledMonth: string | null = null;
  let previousSettledSalaryTotal = 0;
  let previousSettledPaidDate: Date | null = null;

  for (let hop = 0; hop < 12; hop++) {
    const matching = salaryPayouts.filter((s) => s.empId === empId && s.salaryMonth === activeMonth);
    if (matching.length === 0) break;
    previousSettledMonth = activeMonth;
    previousSettledSalaryTotal = round2(matching.reduce((sum, s) => sum + (Number(s.amount) || 0), 0));
    previousSettledPaidDate = matching.reduce(
      (latest, s) => (s.payoutDate > latest ? s.payoutDate : latest),
      matching[0].payoutDate
    );
    activeMonth = getNextMonthKey(activeMonth);
  }

  return {
    activeMonth,
    previousSettledMonth,
    previousSettledSalaryTotal,
    previousSettledPaidDate
  };
}

async function resolveTargetSalaryMonthForEvent(
  empId: number,
  requestedMonth: string,
  eventDate: Date,
  isExactTimestamp: boolean
): Promise<string> {
  const empSalaries = await prisma.employeePayout.findMany({
    where: { empId, type: 'salary' },
    select: { salaryMonth: true, payoutDate: true },
    orderBy: [{ payoutDate: 'asc' }, { id: 'asc' }]
  });
  if (empSalaries.length === 0) return requestedMonth;

  const eventDateStr = getIstParts(eventDate).dateStr;
  const nowDateStr = getIstParts(new Date()).dateStr;
  const nowMs = Date.now();
  let effectiveMonth = requestedMonth;

  for (let hop = 0; hop < 12; hop++) {
    const matching = empSalaries.filter((s) => s.salaryMonth === effectiveMonth);
    if (matching.length === 0) break;

    const latestSalaryDate = matching[matching.length - 1].payoutDate;
    const salDateStr = getIstParts(latestSalaryDate).dateStr;
    const happenedAfterSalary =
      eventDateStr > salDateStr ||
      (eventDateStr === salDateStr &&
        (isExactTimestamp
          ? eventDate.getTime() >= latestSalaryDate.getTime()
          : eventDateStr === nowDateStr && nowMs >= latestSalaryDate.getTime()));

    if (!happenedAfterSalary) break;
    effectiveMonth = getNextMonthKey(effectiveMonth);
  }

  return effectiveMonth;
}

function summarizeEmployeeMonth(
  monthlySalary: number,
  monthlyLeaveAllocated: number,
  monthKey: string,
  payouts: Array<{ amount: number; type: string }>,
  attendances: Array<{ status: string }>
) {
  let salaryPaid = 0;
  let advanceTaken = 0;
  let drawerCashTaken = 0;

  for (const p of payouts) {
    const amt = Number(p.amount) || 0;
    if (p.type === 'salary') salaryPaid += amt;
    else if (p.type === 'advance') advanceTaken += amt;
    else if (p.type === 'drawer_cash') drawerCashTaken += amt;
  }

  let absent = 0;
  let halfDay = 0;
  let leave = 0;
  for (const a of attendances) {
    if (a.status === 'absent') absent++;
    else if (a.status === 'half_day') halfDay++;
    else if (a.status === 'leave') leave++;
  }

  const daysInMonth = getDaysInMonth(monthKey);
  const todayParts = getIstParts(new Date());
  const currentMonthKey = todayParts.monthKey;
  const elapsedDays = monthKey < currentMonthKey
    ? daysInMonth
    : monthKey === currentMonthKey
      ? parseInt(todayParts.dateStr.slice(8, 10), 10)
      : 0;

  const base = round2(monthlySalary);
  const allocatedLeaves = Math.max(0, round2(monthlyLeaveAllocated ?? 2));
  const totalAbsenceDays = round2(absent + leave + halfDay * 0.5);
  const chargeableAbsentDays = Math.max(0, round2(totalAbsenceDays - allocatedLeaves));
  const freeLeavesRemaining = Math.max(0, round2(allocatedLeaves - totalAbsenceDays));
  const dailyRate = daysInMonth > 0 && base > 0 ? round2(base / daysInMonth) : 0;
  const leaveDeduction = chargeableAbsentDays > 0 && base > 0
    ? Math.round((base / daysInMonth) * chargeableAbsentDays)
    : 0;
  const effectivePresentDays = Math.max(0, round2(elapsedDays - totalAbsenceDays));

  salaryPaid = round2(salaryPaid);
  advanceTaken = round2(advanceTaken);
  drawerCashTaken = round2(drawerCashTaken);
  const totalDeductionsTaken = round2(advanceTaken + drawerCashTaken);
  const totalSpent = round2(salaryPaid + totalDeductionsTaken);
  const netSalaryAfterLeave = Math.max(0, round2(base - leaveDeduction));
  const rawRemaining = round2(netSalaryAfterLeave - totalDeductionsTaken - salaryPaid);
  const remainingPayable = Math.max(0, rawRemaining);
  const overdrawnAmount = rawRemaining < 0 ? Math.abs(rawRemaining) : 0;

  return {
    monthlySalary: base,
    monthlyLeaveAllocated: allocatedLeaves,
    daysInMonth,
    dailyRate,
    totalAbsenceDays,
    chargeableAbsentDays,
    freeLeavesRemaining,
    leaveDeduction,
    netSalaryAfterLeave,
    salaryPaid,
    advanceTaken,
    drawerCashTaken,
    totalDeductionsTaken,
    totalSpent,
    remainingPayable,
    overdrawnAmount,
    attendanceStats: {
      present: effectivePresentDays,
      absent,
      halfDay,
      leave,
      totalAbsenceDays,
      markedDays: absent + halfDay + leave
    }
  };
}

async function generateNextEmpCode(): Promise<string> {
  const existing = await prisma.employee.findMany({
    select: { empCode: true }
  });
  let maxNum = 0;
  for (const row of existing) {
    const m = String(row.empCode || '').match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `EMP-${String(maxNum + 1).padStart(3, '0')}`;
}

// ============================================================================
// 1. SHARED TOP SECTION ENDPOINTS (Accessible by BOTH Admin & Staff User)
// ============================================================================

/**
 * GET /api/employees/quick-log?month=YYYY-MM&empId=...
 * Shared top view: lists active employees (basic info only for staff users, never exposing salaries)
 * and month-wise cash/advance entries + totals.
 */
router.get('/quick-log', authenticateToken, async (req: any, res) => {
  try {
    const month = normalizeMonthKey(req.query.month);
    const filterEmpId = req.query.empId ? parseInt(String(req.query.empId), 10) : null;
    const adminUser = isOwnerOrAdmin(req.user);

    const allowedTypes = adminUser
      ? [...VALID_PAYOUT_TYPES]
      : [...STAFF_ALLOWED_TYPES];

    const { start: monthStart, end: monthEnd } = getIstMonthBounds(month);

    const [employees, entries, salaryPayouts] = await Promise.all([
      prisma.employee.findMany({
        where: { isActive: true },
        select: {
          id: true,
          empCode: true,
          name: true,
          roleTitle: true,
          monthlyLeaveAllocated: true
        },
        orderBy: [{ id: 'asc' }]
      }),
      prisma.employeePayout.findMany({
        where: {
          OR: [
            { salaryMonth: month },
            { payoutDate: { gte: monthStart, lte: monthEnd } }
          ],
          type: { in: allowedTypes },
          ...(filterEmpId && !isNaN(filterEmpId) ? { empId: filterEmpId } : {})
        },
        include: {
          employee: {
            select: { id: true, empCode: true, name: true, roleTitle: true }
          }
        },
        orderBy: [{ payoutDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.employeePayout.findMany({
        where: { type: 'salary' },
        select: { empId: true, salaryMonth: true, amount: true, payoutDate: true }
      })
    ]);

    const activeCycleByEmp = new Map<number, string>();
    for (const emp of employees) {
      activeCycleByEmp.set(emp.id, computeActiveCycleForEmployee(emp.id, month, salaryPayouts).activeMonth);
    }
    const targetAttMonths = Array.from(new Set([month, ...Array.from(activeCycleByEmp.values())]));

    const relevantAttendances = await prisma.employeeAttendance.findMany({
      where: {
        OR: [
          { monthKey: { in: targetAttMonths } },
          { date: { startsWith: `${month}-` } }
        ],
        status: { in: ['absent', 'half_day', 'leave'] }
      },
      include: {
        employee: {
          select: { id: true, empCode: true, name: true }
        }
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }]
    });

    const monthAttendances = relevantAttendances.filter(
      (att) => att.monthKey === month || att.date.startsWith(`${month}-`)
    );

    let totalDrawerCash = 0;
    let totalAdvance = 0;
    let totalSalary = 0;

    const perEmployeeMap = new Map<
      number,
      {
        empId: number;
        empCode: string;
        name: string;
        roleTitle: string;
        drawerCashTotal: number;
        advanceTotal: number;
        salaryTotal: number;
        totalTaken: number;
        entriesCount: number;
      }
    >();

    for (const emp of employees) {
      perEmployeeMap.set(emp.id, {
        empId: emp.id,
        empCode: emp.empCode,
        name: emp.name,
        roleTitle: emp.roleTitle,
        drawerCashTotal: 0,
        advanceTotal: 0,
        salaryTotal: 0,
        totalTaken: 0,
        entriesCount: 0
      });
    }

    for (const entry of entries) {
      const amt = Number(entry.amount) || 0;
      if (entry.type === 'drawer_cash') totalDrawerCash += amt;
      else if (entry.type === 'advance') totalAdvance += amt;
      else if (entry.type === 'salary' && adminUser) totalSalary += amt;

      if (!perEmployeeMap.has(entry.empId)) {
        perEmployeeMap.set(entry.empId, {
          empId: entry.empId,
          empCode: entry.employee.empCode,
          name: entry.employee.name,
          roleTitle: entry.employee.roleTitle,
          drawerCashTotal: 0,
          advanceTotal: 0,
          salaryTotal: 0,
          totalTaken: 0,
          entriesCount: 0
        });
      }

      const agg = perEmployeeMap.get(entry.empId)!;
      if (entry.type === 'drawer_cash') agg.drawerCashTotal = round2(agg.drawerCashTotal + amt);
      else if (entry.type === 'advance') agg.advanceTotal = round2(agg.advanceTotal + amt);
      else if (entry.type === 'salary' && adminUser) agg.salaryTotal = round2(agg.salaryTotal + amt);

      agg.totalTaken = round2(agg.drawerCashTotal + agg.advanceTotal + (adminUser ? agg.salaryTotal : 0));
      agg.entriesCount++;
    }

    const totalTaken = round2(totalDrawerCash + totalAdvance + (adminUser ? totalSalary : 0));

    // Non-financial attendance & leave quota summary per active employee (scoped to each employee's active payroll cycle)
    const attStatsMap = new Map<
      number,
      {
        empId: number;
        name: string;
        empCode: string;
        activeMonth: string;
        monthlyLeaveAllocated: number;
        leavesUsed: number;
        freeLeavesRemaining: number;
        absentCount: number;
        halfDayCount: number;
        leaveCount: number;
      }
    >();

    for (const emp of employees) {
      const alloc = Math.max(0, round2(emp.monthlyLeaveAllocated ?? 2));
      attStatsMap.set(emp.id, {
        empId: emp.id,
        name: emp.name,
        empCode: emp.empCode,
        activeMonth: activeCycleByEmp.get(emp.id) || month,
        monthlyLeaveAllocated: alloc,
        leavesUsed: 0,
        freeLeavesRemaining: alloc,
        absentCount: 0,
        halfDayCount: 0,
        leaveCount: 0
      });
    }

    for (const att of relevantAttendances) {
      const stat = attStatsMap.get(att.empId);
      if (!stat || att.monthKey !== stat.activeMonth) continue;
      if (att.status === 'absent') stat.absentCount++;
      else if (att.status === 'half_day') stat.halfDayCount++;
      else if (att.status === 'leave') stat.leaveCount++;
      stat.leavesUsed = round2(stat.absentCount + stat.leaveCount + stat.halfDayCount * 0.5);
      stat.freeLeavesRemaining = Math.max(0, round2(stat.monthlyLeaveAllocated - stat.leavesUsed));
    }

    const publicEmployees = employees.map(({ id, empCode, name, roleTitle }) => ({
      id,
      empCode,
      name,
      roleTitle
    }));

    res.json({
      month,
      isAdmin: adminUser,
      employees: publicEmployees,
      entries,
      attendanceSummary: Array.from(attStatsMap.values()),
      attendanceRecords: monthAttendances,
      summary: {
        totalTaken,
        totalDrawerCash: round2(totalDrawerCash),
        totalAdvance: round2(totalAdvance),
        ...(adminUser ? { totalSalary: round2(totalSalary) } : {}),
        entriesCount: entries.length,
        byEmployee: Array.from(perEmployeeMap.values())
      }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load staff cash log' });
  }
});

/**
 * POST /api/employees/quick-entry
 * Shared entry endpoint: Staff (`user`) can log `drawer_cash` or `advance`.
 * Admins (`owner`/`admin`) can log `drawer_cash`, `advance`, or `salary`.
 */
router.post('/quick-entry', authenticateToken, async (req: any, res) => {
  try {
    const { empId, amount, type, payoutDate, salaryMonth, paymentMethod, note } = req.body;
    const adminUser = isOwnerOrAdmin(req.user);

    const parsedEmpId = parseInt(String(empId), 10);
    if (isNaN(parsedEmpId) || parsedEmpId <= 0) {
      return res.status(400).json({ error: 'Please select a valid employee' });
    }

    const parsedAmount = parseFloat(String(amount));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than ₹0' });
    }

    const entryType = adminUser ? String(type || 'drawer_cash').trim() : 'drawer_cash';
    if (!(VALID_PAYOUT_TYPES as readonly string[]).includes(entryType)) {
      return res.status(400).json({ error: 'Invalid entry type. Use salary, advance, or drawer_cash.' });
    }

    if (!adminUser && type && String(type).trim() !== 'drawer_cash') {
      return res.status(403).json({ error: 'Staff users can only record Cash from Drawer entries.' });
    }

    const employee = await prisma.employee.findUnique({ where: { id: parsedEmpId } });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found' });
    }
    if (!employee.isActive) {
      return res.status(400).json({ error: `${employee.name} is inactive. Re-activate employee before recording entries.` });
    }

    const finalDate = parsePayoutDate(payoutDate);
    const requestedMonth = normalizeMonthKey(salaryMonth, finalDate);
    const isExactTimestamp =
      !payoutDate ||
      (typeof payoutDate === 'string' &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(payoutDate.trim()) ||
          payoutDate.trim() === getIstParts(new Date()).dateStr));
    const finalMonth =
      entryType === 'salary'
        ? requestedMonth
        : await resolveTargetSalaryMonthForEvent(employee.id, requestedMonth, finalDate, isExactTimestamp);
    const finalMethod = !adminUser
      ? 'Drawer Cash'
      : (typeof paymentMethod === 'string' && paymentMethod.trim())
        ? paymentMethod.trim()
        : (entryType === 'drawer_cash' ? 'Drawer Cash' : 'Cash');

    const created = await prisma.employeePayout.create({
      data: {
        empId: employee.id,
        amount: round2(parsedAmount),
        type: entryType,
        paymentMethod: finalMethod,
        payoutDate: finalDate,
        salaryMonth: finalMonth,
        note: typeof note === 'string' && note.trim() ? note.trim() : null,
        recordedBy: req.user?.username || 'staff'
      },
      include: {
        employee: {
          select: { id: true, empCode: true, name: true, roleTitle: true }
        }
      }
    });

    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to record entry' });
  }
});

// ============================================================================
// 2. ADMIN-ONLY EMPLOYEE MANAGEMENT, PROFILES, SALARY & ATTENDANCE ENDPOINTS
// ============================================================================

/**
 * GET /api/employees/overview?month=YYYY-MM
 * Full monthly payroll, expenses, and attendance overview per employee (Admin only).
 */
router.get('/overview', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const month = normalizeMonthKey(req.query.month);
    const todayIst = getIstParts(new Date()).dateStr;

    const [employees, salaryHistory, todayAttendances] = await Promise.all([
      prisma.employee.findMany({
        orderBy: [{ isActive: 'desc' }, { id: 'asc' }]
      }),
      prisma.employeePayout.findMany({
        where: { type: 'salary' },
        include: {
          employee: { select: { id: true, empCode: true, name: true, roleTitle: true } }
        },
        orderBy: [{ salaryMonth: 'desc' }, { payoutDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.employeeAttendance.findMany({
        where: { date: todayIst }
      })
    ]);

    const cycleByEmp = new Map<number, ReturnType<typeof computeActiveCycleForEmployee>>();
    for (const emp of employees) {
      cycleByEmp.set(emp.id, computeActiveCycleForEmployee(emp.id, month, salaryHistory));
    }
    const targetMonths = Array.from(
      new Set(Array.from(cycleByEmp.values()).map((c) => c.activeMonth))
    );

    const [payouts, attendances] = await Promise.all([
      prisma.employeePayout.findMany({
        where: { salaryMonth: { in: targetMonths } },
        orderBy: [{ payoutDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.employeeAttendance.findMany({
        where: { monthKey: { in: targetMonths } },
        include: {
          employee: { select: { id: true, empCode: true, name: true, roleTitle: true } }
        },
        orderBy: [{ date: 'desc' }, { id: 'desc' }]
      })
    ]);

    const payoutsByEmpMonth = new Map<string, typeof payouts>();
    for (const p of payouts) {
      const k = `${p.empId}::${p.salaryMonth}`;
      if (!payoutsByEmpMonth.has(k)) payoutsByEmpMonth.set(k, []);
      payoutsByEmpMonth.get(k)!.push(p);
    }

    const attByEmpMonth = new Map<string, typeof attendances>();
    for (const a of attendances) {
      const k = `${a.empId}::${a.monthKey}`;
      if (!attByEmpMonth.has(k)) attByEmpMonth.set(k, []);
      attByEmpMonth.get(k)!.push(a);
    }

    const todayStatusByEmp = new Map<number, string>();
    for (const ta of todayAttendances) {
      todayStatusByEmp.set(ta.empId, ta.status);
    }

    let totalBasePayroll = 0;
    let totalLeaveDeduction = 0;
    let totalSalaryPaid = 0;
    let totalAdvances = 0;
    let totalDrawerCash = 0;
    let totalSpent = 0;
    let totalRemainingPayable = 0;

    const enrichedEmployees = employees.map((emp) => {
      const cycle = cycleByEmp.get(emp.id) || {
        activeMonth: month,
        previousSettledMonth: null,
        previousSettledSalaryTotal: 0,
        previousSettledPaidDate: null
      };
      const cycleKey = `${emp.id}::${cycle.activeMonth}`;
      const empPayouts = payoutsByEmpMonth.get(cycleKey) || [];
      const empAtt = attByEmpMonth.get(cycleKey) || [];
      const summary = summarizeEmployeeMonth(
        emp.monthlySalary,
        emp.monthlyLeaveAllocated,
        cycle.activeMonth,
        empPayouts,
        empAtt
      );

      if (emp.isActive) {
        totalBasePayroll += summary.monthlySalary;
      }
      totalLeaveDeduction += summary.leaveDeduction;
      totalSalaryPaid += summary.salaryPaid;
      totalAdvances += summary.advanceTaken;
      totalDrawerCash += summary.drawerCashTaken;
      totalSpent += summary.totalSpent;
      totalRemainingPayable += summary.remainingPayable;

      return {
        ...emp,
        displayMonth: cycle.activeMonth,
        previousSettledMonth: cycle.previousSettledMonth,
        previousSettledSalaryTotal: cycle.previousSettledSalaryTotal,
        previousSettledPaidDate: cycle.previousSettledPaidDate,
        todayStatus: todayStatusByEmp.get(emp.id) || 'present',
        salaryPayoutsThisMonth: empPayouts
          .filter((p) => p.type === 'salary')
          .map((p) => ({
            id: p.id,
            amount: p.amount,
            payoutDate: p.payoutDate,
            paymentMethod: p.paymentMethod,
            note: p.note,
            recordedBy: p.recordedBy
          })),
        monthSummary: summary
      };
    });

    const exceptionAttendanceRecords = attendances.filter((a) =>
      a.status === 'absent' || a.status === 'half_day' || a.status === 'leave'
    );

    res.json({
      month,
      todayDate: todayIst,
      totals: {
        activeEmployees: employees.filter((e) => e.isActive).length,
        totalEmployees: employees.length,
        totalBasePayroll: round2(totalBasePayroll),
        totalLeaveDeduction: round2(totalLeaveDeduction),
        totalSalaryPaid: round2(totalSalaryPaid),
        totalAdvances: round2(totalAdvances),
        totalDrawerCash: round2(totalDrawerCash),
        totalSpent: round2(totalSpent),
        totalRemainingPayable: round2(totalRemainingPayable)
      },
      attendanceRecords: exceptionAttendanceRecords,
      salaryHistory,
      employees: enrichedEmployees
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load staff overview' });
  }
});

/**
 * POST /api/employees
 * Create a new employee profile (Admin only).
 */
router.post('/', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const { empCode, name, phoneNumber, roleTitle, monthlySalary, monthlyLeaveAllocated, joiningDate, notes } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Employee name is required' });
    }
    if (!phoneNumber || !String(phoneNumber).trim()) {
      return res.status(400).json({ error: 'Employee phone number is required' });
    }

    const parsedSalary = monthlySalary !== undefined && monthlySalary !== '' ? parseFloat(String(monthlySalary)) : 0;
    if (isNaN(parsedSalary) || parsedSalary < 0) {
      return res.status(400).json({ error: 'Monthly salary must be 0 or greater' });
    }

    const parsedLeave = (monthlyLeaveAllocated !== undefined && monthlyLeaveAllocated !== '')
      ? parseFloat(String(monthlyLeaveAllocated))
      : 2;
    if (isNaN(parsedLeave) || parsedLeave < 0) {
      return res.status(400).json({ error: 'Monthly leave allocated must be 0 or greater' });
    }

    const finalCode = (typeof empCode === 'string' && empCode.trim())
      ? empCode.trim().toUpperCase()
      : await generateNextEmpCode();

    const duplicateCode = await prisma.employee.findUnique({ where: { empCode: finalCode } });
    if (duplicateCode) {
      return res.status(400).json({ error: `Employee ID "${finalCode}" already exists` });
    }

    const created = await prisma.employee.create({
      data: {
        empCode: finalCode,
        name: String(name).trim(),
        phoneNumber: String(phoneNumber).trim(),
        roleTitle: (typeof roleTitle === 'string' && roleTitle.trim()) ? roleTitle.trim() : 'Staff',
        monthlySalary: round2(parsedSalary),
        monthlyLeaveAllocated: round2(parsedLeave),
        joiningDate: joiningDate ? parsePayoutDate(joiningDate) : new Date(),
        notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null,
        isActive: true
      }
    });

    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to create employee' });
  }
});

/**
 * GET /api/employees/:id?month=YYYY-MM&allMonths=true
 * Full individual Employee Profile: salary summary, attendance dates, salary days, advance/drawer cash days.
 */
router.get('/:id', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const empId = parseInt(req.params.id, 10);
    if (isNaN(empId)) {
      return res.status(400).json({ error: 'Invalid employee ID' });
    }

    const month = normalizeMonthKey(req.query.month);
    const includeAllMonths = String(req.query.allMonths || '').toLowerCase() === 'true';

    const employee = await prisma.employee.findUnique({ where: { id: empId } });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found' });
    }

    const [monthPayouts, allPayouts, monthAttendances] = await Promise.all([
      prisma.employeePayout.findMany({
        where: { empId, salaryMonth: month },
        orderBy: [{ payoutDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.employeePayout.findMany({
        where: { empId },
        orderBy: [{ payoutDate: 'desc' }, { id: 'desc' }]
      }),
      prisma.employeeAttendance.findMany({
        where: {
          empId,
          OR: [{ monthKey: month }, { date: { startsWith: `${month}-` } }]
        },
        orderBy: { date: 'asc' }
      })
    ]);

    const monthSummary = summarizeEmployeeMonth(
      employee.monthlySalary,
      employee.monthlyLeaveAllocated,
      month,
      monthPayouts,
      monthAttendances.filter((a) => a.monthKey === month)
    );

    let lifetimeSalary = 0;
    let lifetimeAdvance = 0;
    let lifetimeDrawerCash = 0;
    const monthTotalsMap = new Map<
      string,
      { month: string; salary: number; advance: number; drawerCash: number; total: number; count: number }
    >();

    for (const p of allPayouts) {
      const amt = Number(p.amount) || 0;
      if (p.type === 'salary') lifetimeSalary += amt;
      else if (p.type === 'advance') lifetimeAdvance += amt;
      else if (p.type === 'drawer_cash') lifetimeDrawerCash += amt;

      if (!monthTotalsMap.has(p.salaryMonth)) {
        monthTotalsMap.set(p.salaryMonth, {
          month: p.salaryMonth,
          salary: 0,
          advance: 0,
          drawerCash: 0,
          total: 0,
          count: 0
        });
      }
      const mAgg = monthTotalsMap.get(p.salaryMonth)!;
      if (p.type === 'salary') mAgg.salary = round2(mAgg.salary + amt);
      else if (p.type === 'advance') mAgg.advance = round2(mAgg.advance + amt);
      else if (p.type === 'drawer_cash') mAgg.drawerCash = round2(mAgg.drawerCash + amt);
      mAgg.total = round2(mAgg.salary + mAgg.advance + mAgg.drawerCash);
      mAgg.count++;
    }

    res.json({
      month,
      employee,
      monthSummary,
      attendances: monthAttendances,
      payouts: includeAllMonths ? allPayouts : monthPayouts,
      monthWiseBreakdown: Array.from(monthTotalsMap.values()).sort((a, b) => b.month.localeCompare(a.month)),
      lifetimeTotals: {
        salaryPaid: round2(lifetimeSalary),
        advanceTaken: round2(lifetimeAdvance),
        drawerCashTaken: round2(lifetimeDrawerCash),
        totalExpense: round2(lifetimeSalary + lifetimeAdvance + lifetimeDrawerCash),
        entriesCount: allPayouts.length
      }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load employee profile' });
  }
});

/**
 * PATCH /api/employees/:id
 * Edit employee details / salary / active state (Admin only).
 */
router.patch('/:id', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const empId = parseInt(req.params.id, 10);
    if (isNaN(empId)) return res.status(400).json({ error: 'Invalid employee ID' });

    const existing = await prisma.employee.findUnique({ where: { id: empId } });
    if (!existing) return res.status(404).json({ error: 'Employee not found' });

    const { empCode, name, phoneNumber, roleTitle, monthlySalary, monthlyLeaveAllocated, joiningDate, isActive, notes } = req.body;
    const data: any = {};

    if (typeof empCode === 'string' && empCode.trim()) {
      const normalizedCode = empCode.trim().toUpperCase();
      if (normalizedCode !== existing.empCode) {
        const clash = await prisma.employee.findUnique({ where: { empCode: normalizedCode } });
        if (clash) return res.status(400).json({ error: `Employee ID "${normalizedCode}" already exists` });
        data.empCode = normalizedCode;
      }
    }
    if (typeof name === 'string' && name.trim()) data.name = name.trim();
    if (typeof phoneNumber === 'string' && phoneNumber.trim()) data.phoneNumber = phoneNumber.trim();
    if (typeof roleTitle === 'string' && roleTitle.trim()) data.roleTitle = roleTitle.trim();
    if (monthlySalary !== undefined && monthlySalary !== '') {
      const s = parseFloat(String(monthlySalary));
      if (isNaN(s) || s < 0) return res.status(400).json({ error: 'Monthly salary must be 0 or greater' });
      data.monthlySalary = round2(s);
    }
    if (monthlyLeaveAllocated !== undefined && monthlyLeaveAllocated !== '') {
      const l = parseFloat(String(monthlyLeaveAllocated));
      if (isNaN(l) || l < 0) return res.status(400).json({ error: 'Monthly leave allocated must be 0 or greater' });
      data.monthlyLeaveAllocated = round2(l);
    }
    if (joiningDate) data.joiningDate = parsePayoutDate(joiningDate);
    if (typeof isActive === 'boolean') data.isActive = isActive;
    if (notes !== undefined) data.notes = typeof notes === 'string' && notes.trim() ? notes.trim() : null;

    const updated = await prisma.employee.update({
      where: { id: empId },
      data
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update employee' });
  }
});

/**
 * DELETE /api/employees/:id
 * Permanently deletes an employee if unused, or marks inactive if financial/attendance history exists (Admin only).
 */
router.delete('/:id', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const empId = parseInt(req.params.id, 10);
    if (isNaN(empId)) return res.status(400).json({ error: 'Invalid employee ID' });

    const existing = await prisma.employee.findUnique({
      where: { id: empId },
      include: {
        _count: { select: { payouts: true, attendances: true } }
      }
    });
    if (!existing) return res.status(404).json({ error: 'Employee not found' });

    if (existing._count.payouts > 0 || existing._count.attendances > 0) {
      const updated = await prisma.employee.update({
        where: { id: empId },
        data: { isActive: false }
      });
      return res.json({
        softDeleted: true,
        employee: updated,
        message: `${existing.name} has expense/attendance history and was archived (marked inactive).`
      });
    }

    await prisma.employee.delete({ where: { id: empId } });
    res.json({ softDeleted: false, message: `${existing.name} removed cleanly.` });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to remove employee' });
  }
});

/**
 * PATCH /api/employees/payouts/:payoutId
 * Edit a payout/expense row (Admin only).
 */
router.patch('/payouts/:payoutId', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const payoutId = parseInt(req.params.payoutId, 10);
    if (isNaN(payoutId)) return res.status(400).json({ error: 'Invalid payout ID' });

    const existing = await prisma.employeePayout.findUnique({ where: { id: payoutId } });
    if (!existing) return res.status(404).json({ error: 'Payout entry not found' });

    const { amount, type, paymentMethod, payoutDate, salaryMonth, note } = req.body;
    const data: any = {};

    if (amount !== undefined) {
      const num = parseFloat(String(amount));
      if (isNaN(num) || num <= 0) return res.status(400).json({ error: 'Amount must be greater than ₹0' });
      data.amount = round2(num);
    }
    if (type !== undefined) {
      if (!(VALID_PAYOUT_TYPES as readonly string[]).includes(String(type))) {
        return res.status(400).json({ error: 'Invalid entry type' });
      }
      data.type = String(type);
    }
    if (typeof paymentMethod === 'string' && paymentMethod.trim()) {
      data.paymentMethod = paymentMethod.trim();
    }
    if (payoutDate) {
      data.payoutDate = parsePayoutDate(payoutDate);
    }
    if (salaryMonth) {
      data.salaryMonth = normalizeMonthKey(salaryMonth, data.payoutDate || existing.payoutDate);
    }
    if (note !== undefined) {
      data.note = typeof note === 'string' && note.trim() ? note.trim() : null;
    }

    const updated = await prisma.employeePayout.update({
      where: { id: payoutId },
      data,
      include: {
        employee: {
          select: { id: true, empCode: true, name: true, roleTitle: true }
        }
      }
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update payout entry' });
  }
});

/**
 * DELETE /api/employees/payouts/:payoutId
 * Delete a payout/expense row (Admin only).
 */
router.delete('/payouts/:payoutId', authenticateToken, requireAdmin, async (req: any, res) => {
  try {
    const payoutId = parseInt(req.params.payoutId, 10);
    if (isNaN(payoutId)) return res.status(400).json({ error: 'Invalid payout ID' });

    const existing = await prisma.employeePayout.findUnique({ where: { id: payoutId } });
    if (!existing) return res.status(404).json({ error: 'Payout entry not found' });

    await prisma.employeePayout.delete({ where: { id: payoutId } });
    res.json({ deleted: true, id: payoutId });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete payout entry' });
  }
});

/**
 * POST /api/employees/:id/attendance
 * Mark Leave / Absent / Half Day (accessible to Admin & Staff user).
 * Clearing/resetting back to Present is strictly Admin-only.
 */
router.post('/:id/attendance', authenticateToken, async (req: any, res) => {
  try {
    const empId = parseInt(req.params.id, 10);
    if (isNaN(empId)) return res.status(400).json({ error: 'Invalid employee ID' });

    const adminUser = isOwnerOrAdmin(req.user);
    const { date, status, note } = req.body;
    const dateStr = (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()))
      ? date.trim()
      : getIstParts(new Date()).dateStr;

    if (!status || status === 'present') {
      if (!adminUser) {
        return res.status(403).json({ error: 'Only Admin can reset or clear a marked leave/absence.' });
      }
      // By default every employee is Present; clearing/marking 'present' removes any Leave/Absent/Half-Day mark
      await prisma.employeeAttendance.deleteMany({ where: { empId, date: dateStr } });
      return res.json({ cleared: true, status: 'present', empId, date: dateStr });
    }

    if (!(VALID_ATTENDANCE_STATUSES as readonly string[]).includes(String(status))) {
      return res.status(400).json({ error: 'Invalid status. Use present, absent, half_day, or leave.' });
    }

    const employee = await prisma.employee.findUnique({ where: { id: empId } });
    if (!employee) return res.status(404).json({ error: 'Employee not found' });

    const monthKey = await resolveTargetSalaryMonthForEvent(
      empId,
      dateStr.slice(0, 7),
      new Date(`${dateStr}T12:00:00+05:30`),
      false
    );

    if (status === 'leave') {
      const monthRows = await prisma.employeeAttendance.findMany({
        where: { empId, monthKey }
      });
      let usedExcludingThisDay = 0;
      for (const row of monthRows) {
        if (row.date === dateStr) continue;
        if (row.status === 'absent' || row.status === 'leave') usedExcludingThisDay += 1;
        else if (row.status === 'half_day') usedExcludingThisDay += 0.5;
      }
      const allocated = Math.max(0, round2(employee.monthlyLeaveAllocated ?? 2));
      if (usedExcludingThisDay >= allocated) {
        return res.status(400).json({
          error: `All ${allocated} allocated monthly leaves for ${employee.name} are already used. Please mark Absent or Half Day instead.`
        });
      }
    }

    const record = await prisma.employeeAttendance.upsert({
      where: { empId_date: { empId, date: dateStr } },
      update: {
        status: String(status),
        monthKey,
        note: typeof note === 'string' && note.trim() ? note.trim() : null,
        markedBy: req.user?.username || 'admin'
      },
      create: {
        empId,
        date: dateStr,
        monthKey,
        status: String(status),
        note: typeof note === 'string' && note.trim() ? note.trim() : null,
        markedBy: req.user?.username || 'admin'
      }
    });

    res.json(record);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to mark attendance' });
  }
});

export default router;

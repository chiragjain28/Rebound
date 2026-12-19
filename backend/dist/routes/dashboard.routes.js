"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const index_1 = require("../index");
const auth_1 = require("../middleware/auth");
const pricing_1 = require("../utils/pricing");
const istDate_1 = require("../utils/istDate");
const router = (0, express_1.Router)();
function formatPlayStationName(tp) {
    if (tp.table?.name)
        return tp.table.name;
    if (tp.table) {
        const label = tp.table.gameType === 'MidSnooker' ? 'Mid Snooker' : tp.table.gameType;
        return `${label} Table ${tp.table.number}`;
    }
    if (tp.gameType === 'PS4')
        return 'PS4 Station';
    if (tp.gameType === 'MidSnooker')
        return 'Mid Snooker';
    return tp.gameType;
}
router.get('/', auth_1.authenticateToken, async (req, res) => {
    try {
        const dateQuery = (req.query.date || '').trim();
        let targetDate = new Date();
        if (dateQuery) {
            targetDate = new Date(dateQuery);
        }
        const dayStart = new Date(targetDate);
        dayStart.setHours(0, 0, 0, 0);
        const dayEnd = new Date(targetDate);
        dayEnd.setHours(23, 59, 59, 999);
        const [tables, activePlays, bookings, unpaidCredits, activeVisitsRaw] = await Promise.all([
            index_1.prisma.table.findMany({
                orderBy: [
                    { gameType: 'asc' },
                    { number: 'asc' }
                ]
            }),
            index_1.prisma.tablePlay.findMany({
                where: { endTime: null },
                include: {
                    table: true,
                    visit: {
                        include: {
                            customer: true,
                            orders: {
                                include: { menuItem: true }
                            }
                        }
                    }
                },
                orderBy: { startTime: 'asc' }
            }),
            index_1.prisma.tableBooking.findMany({
                orderBy: { bookingTime: 'asc' },
                include: { table: true }
            }),
            index_1.prisma.creditRecord.findMany({
                where: { status: 'unpaid' }
            }),
            index_1.prisma.visit.findMany({
                where: { status: 'active' },
                include: {
                    customer: true,
                    orders: { select: { id: true, quantity: true, price: true, createdAt: true } },
                    tablePlays: {
                        include: { table: { select: { id: true, number: true, name: true, gameType: true, ratePerHour: true } } },
                        orderBy: { startTime: 'asc' }
                    },
                    payments: { select: { id: true, amount: true, type: true, createdAt: true } }
                }
            })
        ]);
        // Auto-heal & reconcile table status with active plays (source of truth)
        const activeTableIds = new Set(activePlays.map(tp => tp.tableId).filter(Boolean));
        for (const t of tables) {
            const shouldBeOccupied = activeTableIds.has(t.id);
            if ((t.status === 'occupied') !== shouldBeOccupied) {
                t.status = shouldBeOccupied ? 'occupied' : 'available';
                index_1.prisma.table.update({
                    where: { id: t.id },
                    data: { status: t.status }
                }).catch(err => console.error(`Error auto-healing table ${t.id}:`, err));
            }
        }
        const formattedActivePlays = activePlays.map(tp => {
            const elapsedMinutes = Math.max(0, Math.floor((Date.now() - new Date(tp.startTime).getTime()) / 60000));
            const hours = Math.floor(elapsedMinutes / 60);
            const mins = elapsedMinutes % 60;
            const durationStr = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
            const rate = (0, pricing_1.getPlayHourlyRate)(tp);
            const runningCost = Math.round((elapsedMinutes / 60) * rate * 100) / 100;
            return {
                id: tp.id,
                visitId: tp.visitId,
                tableId: tp.tableId,
                gameType: tp.gameType,
                playerCount: tp.playerCount || 1,
                stationName: formatPlayStationName(tp),
                tableNumber: tp.table?.number,
                startTime: tp.startTime,
                durationStr,
                elapsedMinutes,
                runningCost,
                ratePerHour: rate,
                customerName: tp.visit?.customer?.name || 'Walk-in',
                customerPhone: tp.visit?.customer?.phone || '',
                customerId: tp.visit?.customer?.id,
                currentCreditDue: tp.visit?.customer?.currentCreditDue || 0,
                ordersCount: tp.visit?.orders?.length || 0,
                orders: tp.visit?.orders || []
            };
        });
        const nowMs = Date.now();
        const formattedActiveVisits = activeVisitsRaw
            .map(v => {
            const itemsTotal = v.orders.reduce((sum, o) => sum + (o.quantity * o.price), 0);
            const liveTablesTotal = v.tablePlays.reduce((sum, tp) => {
                if (tp.endTime)
                    return sum + (tp.cost || 0);
                const durationMinutes = Math.max(0, (nowMs - new Date(tp.startTime).getTime()) / 60000);
                if (durationMinutes < 1)
                    return sum;
                return sum + Math.round((durationMinutes / 60) * (0, pricing_1.getPlayHourlyRate)(tp));
            }, 0);
            const totalBill = Math.round((itemsTotal + liveTablesTotal + (v.customAmount || 0)) * 100) / 100;
            const paidAmount = v.payments
                .filter(p => p.type !== 'credit_settlement' && p.type !== 'advance_deposit')
                .reduce((sum, p) => sum + (p.amount || 0), 0);
            const balanceDue = Math.max(0, Math.round((totalBill - paidAmount) * 100) / 100);
            const advanceBalance = v.customer?.advanceBalance || 0;
            const previousCreditDue = unpaidCredits
                .filter(cr => {
                if (cr.customerId !== v.customerId || cr.visitId === v.id)
                    return false;
                if (!cr.createdAt || !v.startTime)
                    return true;
                return new Date(cr.createdAt).getTime() <= new Date(v.startTime).getTime();
            })
                .reduce((sum, cr) => sum + Math.max(0, cr.amount - (cr.settledAmount || 0)), 0);
            const effectiveVisitDue = Math.max(0, Math.round((balanceDue - advanceBalance) * 100) / 100);
            const netTotal = Math.round((effectiveVisitDue + previousCreditDue) * 100) / 100;
            const timestamps = [
                new Date(v.startTime).getTime(),
                new Date(v.updatedAt).getTime(),
                ...v.orders.map(o => new Date(o.createdAt).getTime()),
                ...v.tablePlays.map(tp => new Date(tp.endTime || tp.startTime).getTime()),
                ...v.payments.map(p => new Date(p.createdAt).getTime())
            ];
            const lastActivityMs = Math.max(...timestamps);
            const activeTables = v.tablePlays
                .filter(tp => !tp.endTime)
                .map(tp => ({
                id: tp.id,
                stationName: formatPlayStationName(tp),
                startTime: tp.startTime,
            }));
            const ordersCount = v.orders.reduce((sum, o) => sum + o.quantity, 0);
            return {
                id: v.id,
                customerId: v.customerId,
                customerName: v.customer?.name || 'Walk-in',
                customerPhone: v.customer?.phone || '',
                advanceBalance,
                previousCreditDue: Math.round(previousCreditDue * 100) / 100,
                netTotal,
                startTime: v.startTime,
                lastActivityAt: new Date(lastActivityMs).toISOString(),
                lastActivityMs,
                totalBill,
                paidAmount: Math.round(paidAmount * 100) / 100,
                balanceDue,
                activeTables,
                activeTablesCount: activeTables.length,
                tablesCount: v.tablePlays.length,
                ordersCount
            };
        })
            .sort((a, b) => b.lastActivityMs - a.lastActivityMs);
        res.json({
            tables,
            activePlays: formattedActivePlays,
            activePlaysCount: formattedActivePlays.length,
            activeVisitsCount: formattedActiveVisits.length,
            activeVisits: formattedActiveVisits.slice(0, 5),
            allActiveVisits: formattedActiveVisits,
            bookings
        });
    }
    catch (error) {
        console.error('Error fetching dashboard summary:', error);
        res.status(500).json({ error: error.message });
    }
});
router.get('/tables', auth_1.authenticateToken, async (req, res) => {
    try {
        const [tables, activePlays] = await Promise.all([
            index_1.prisma.table.findMany({
                orderBy: [
                    { gameType: 'asc' },
                    { number: 'asc' }
                ]
            }),
            index_1.prisma.tablePlay.findMany({
                where: { endTime: null },
                select: { tableId: true }
            })
        ]);
        const activeTableIds = new Set(activePlays.map(tp => tp.tableId).filter(Boolean));
        for (const t of tables) {
            const shouldBeOccupied = activeTableIds.has(t.id);
            if ((t.status === 'occupied') !== shouldBeOccupied) {
                t.status = shouldBeOccupied ? 'occupied' : 'available';
                index_1.prisma.table.update({
                    where: { id: t.id },
                    data: { status: t.status }
                }).catch(err => console.error(`Error auto-healing table ${t.id}:`, err));
            }
        }
        res.json(tables);
    }
    catch (error) {
        res.status(500).json({ error: error.message });
    }
});
// GET /api/dashboard/analytics - Comprehensive sales, revenue & customer retention breakdown
router.get('/analytics', auth_1.authenticateToken, auth_1.requireAdmin, async (req, res) => {
    try {
        const range = req.query.range || '30days';
        const now = new Date();
        const startOfDay = new Date(now);
        startOfDay.setHours(0, 0, 0, 0);
        const startOfWeek = new Date(now);
        startOfWeek.setDate(now.getDate() - 7);
        startOfWeek.setHours(0, 0, 0, 0);
        const startOfMonth = new Date(now);
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);
        const startOf30Days = new Date(now);
        startOf30Days.setDate(now.getDate() - 30);
        startOf30Days.setHours(0, 0, 0, 0);
        let startDate = new Date();
        let endDate = new Date();
        let daysInRange = 30;
        let periodLabel = 'Last 30 Days';
        if (req.query.startDate && req.query.endDate) {
            const parseDateTimeBound = (dateStr, timeStr, fallbackTime, secMs) => {
                const dParts = dateStr.trim().split('-').map(Number);
                if (dParts.length !== 3 || dParts.some(Number.isNaN))
                    return null;
                let [hh, mm] = fallbackTime;
                if (timeStr && timeStr.trim()) {
                    const tParts = timeStr.trim().split(':').map(Number);
                    if (tParts.length < 2 || tParts.some(Number.isNaN))
                        return null;
                    [hh, mm] = [tParts[0], tParts[1]];
                }
                return new Date(dParts[0], dParts[1] - 1, dParts[2], hh, mm, secMs[0], secMs[1]);
            };
            const startTimeStr = typeof req.query.startTime === 'string' ? req.query.startTime : undefined;
            const endTimeStr = typeof req.query.endTime === 'string' ? req.query.endTime : undefined;
            const parsedStart = parseDateTimeBound(String(req.query.startDate), startTimeStr, [0, 0], [0, 0]);
            const parsedEnd = parseDateTimeBound(String(req.query.endDate), endTimeStr, [23, 59], [59, 999]);
            if (!parsedStart || !parsedEnd || parsedStart > parsedEnd) {
                return res.status(400).json({ error: 'Invalid custom range: start date/time must be before end date/time.' });
            }
            startDate = parsedStart;
            endDate = parsedEnd;
            daysInRange = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime() + 1) / (1000 * 60 * 60 * 24)));
            const hasCustomTimes = Boolean((startTimeStr && startTimeStr !== '00:00') ||
                (endTimeStr && endTimeStr !== '23:59'));
            const sameCalendarDay = String(req.query.startDate) === String(req.query.endDate);
            if (hasCustomTimes) {
                const fmtDt = (d) => `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
                periodLabel = `${fmtDt(startDate)} – ${fmtDt(endDate)}`;
            }
            else if (sameCalendarDay) {
                periodLabel = startDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            }
            else {
                const sLbl = startDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
                const eLbl = endDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                periodLabel = `${sLbl} – ${eLbl}`;
            }
        }
        else if (req.query.date) {
            // Specific date format: YYYY-MM-DD
            const dateStr = req.query.date;
            const parts = dateStr.split('-').map(Number);
            if (parts.length === 3) {
                startDate = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
                endDate = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
                daysInRange = 1;
                periodLabel = startDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            }
        }
        else if (req.query.month) {
            // Specific month format: YYYY-MM
            const monthStr = req.query.month;
            const parts = monthStr.split('-').map(Number);
            if (parts.length === 2) {
                startDate = new Date(parts[0], parts[1] - 1, 1, 0, 0, 0, 0);
                endDate = new Date(parts[0], parts[1], 0, 23, 59, 59, 999);
                daysInRange = endDate.getDate();
                periodLabel = startDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
            }
        }
        else {
            if (range === 'today') {
                startDate = new Date(startOfDay);
                endDate = new Date();
                daysInRange = 1;
                periodLabel = 'Today';
            }
            else if (range === '7days') {
                startDate = new Date(startOfWeek);
                endDate = new Date();
                daysInRange = 7;
                periodLabel = 'Last 7 Days';
            }
            else if (range === 'month') {
                startDate = new Date(startOfMonth);
                endDate = new Date();
                daysInRange = Math.max(1, now.getDate());
                periodLabel = 'This Month';
            }
            else {
                startDate = new Date(startOf30Days);
                endDate = new Date();
                daysInRange = 30;
                periodLabel = 'Last 30 Days';
            }
        }
        // Benchmark boundary to ensure accurate daily, weekly, monthly active table hours
        const benchmarkStart = new Date(Math.min(startDate.getTime(), startOf30Days.getTime(), startOfMonth.getTime(), startOfWeek.getTime(), startOfDay.getTime()));
        // Ensure end-of-day bound for date-only staff payouts on the endDate calendar day
        const staffPayoutEndDate = new Date(endDate);
        if (staffPayoutEndDate.getHours() !== 23 ||
            staffPayoutEndDate.getMinutes() !== 59) {
            staffPayoutEndDate.setHours(23, 59, 59, 999);
        }
        const [completedVisits, legacySessions, payments, benchmarkTablePlays, benchmarkLegacySessions, staffPayouts] = await Promise.all([
            index_1.prisma.visit.findMany({
                where: {
                    status: 'completed',
                    startTime: { gte: startDate, lte: endDate }
                },
                include: {
                    customer: true,
                    tablePlays: {
                        include: { table: true }
                    },
                    orders: {
                        include: { menuItem: true }
                    },
                    payments: true,
                    creditRecords: true
                },
                orderBy: { startTime: 'desc' }
            }),
            index_1.prisma.legacySession.findMany({
                where: {
                    startTime: { gte: startDate, lte: endDate }
                },
                orderBy: { startTime: 'desc' }
            }),
            index_1.prisma.payment.findMany({
                where: {
                    createdAt: { gte: startDate, lte: endDate }
                }
            }),
            index_1.prisma.tablePlay.findMany({
                where: {
                    startTime: { gte: benchmarkStart },
                    endTime: { not: null }
                },
                include: { table: true }
            }),
            index_1.prisma.legacySession.findMany({
                where: {
                    startTime: { gte: benchmarkStart }
                },
                select: { startTime: true, endTime: true, tablePlays: true }
            }),
            index_1.prisma.employeePayout.findMany({
                where: {
                    payoutDate: { gte: startDate, lte: staffPayoutEndDate }
                },
                include: {
                    employee: {
                        select: { id: true, empCode: true, name: true, roleTitle: true }
                    }
                }
            })
        ]);
        // Duration calculation helper: only count finalized/completed plays.
        // If a game is currently running (no endTime), it is NOT counted until it ends.
        function getPlayDurationHours(start, end) {
            if (!start || !end)
                return 0;
            const s = new Date(start).getTime();
            const e = new Date(end).getTime();
            const diff = (e - s) / (1000 * 60 * 60);
            return (diff > 0 && diff < 16) ? diff : (diff >= 16 ? 4 : 0);
        }
        function normalizeGameType(gt) {
            const s = (gt || '').toLowerCase();
            if (s.includes('snooker'))
                return 'MidSnooker';
            if (s.includes('ps4') || s.includes('ps5') || s.includes('playstation'))
                return 'PS4';
            if (s.includes('pool'))
                return 'Pool';
            return 'Other';
        }
        const allBenchmarkPlays = [];
        for (const tp of benchmarkTablePlays) {
            if (!tp.endTime)
                continue;
            const hours = getPlayDurationHours(tp.startTime, tp.endTime);
            if (hours > 0) {
                allBenchmarkPlays.push({
                    startTime: new Date(tp.startTime),
                    hours,
                    gameType: normalizeGameType(tp.gameType || tp.table?.gameType)
                });
            }
        }
        for (const ls of benchmarkLegacySessions) {
            const plays = Array.isArray(ls.tablePlays) ? ls.tablePlays : [];
            for (const tp of plays) {
                if (!tp.startTime || !tp.endTime)
                    continue;
                const hours = getPlayDurationHours(tp.startTime, tp.endTime);
                if (hours > 0) {
                    allBenchmarkPlays.push({
                        startTime: new Date(tp.startTime),
                        hours,
                        gameType: normalizeGameType(tp.gameType || tp.tableName)
                    });
                }
            }
        }
        const calcHoursForPeriod = (since) => {
            const filtered = allBenchmarkPlays.filter(p => p.startTime >= since);
            return filtered.reduce((acc, p) => acc + p.hours, 0);
        };
        const todayHours = calcHoursForPeriod(startOfDay);
        const weekHours = calcHoursForPeriod(startOfWeek);
        const monthHours = calcHoursForPeriod(startOfMonth);
        // Filtered range active table hours & breakdown
        const periodPlays = allBenchmarkPlays.filter(p => p.startTime >= startDate && p.startTime <= endDate);
        const periodHours = periodPlays.reduce((acc, p) => acc + p.hours, 0);
        const byGameType = {
            pool: 0,
            midSnooker: 0,
            ps4: 0,
            other: 0
        };
        for (const p of periodPlays) {
            if (p.gameType === 'Pool')
                byGameType.pool += p.hours;
            else if (p.gameType === 'MidSnooker')
                byGameType.midSnooker += p.hours;
            else if (p.gameType === 'PS4')
                byGameType.ps4 += p.hours;
            else
                byGameType.other += p.hours;
        }
        const dailyAverageHours = daysInRange > 0 ? periodHours / daysInRange : 0;
        let tableRevenue = 0;
        let cafeRevenue = 0;
        let drinksRevenue = 0;
        let cigarettesRevenue = 0;
        let otherMenuRevenue = 0;
        const itemSalesMap = new Map();
        const customerPhoneSet = new Set();
        const dailyMap = new Map();
        const customerSpendMap = new Map();
        function recordCustomerSpend(customerId, name, phone, tablesAmount, cafeAmount, totalAmount) {
            const cleanPhone = (phone || '').trim();
            const cleanName = (name || '').trim() || 'Guest';
            const key = customerId != null
                ? `id:${customerId}`
                : cleanPhone
                    ? `phone:${cleanPhone}`
                    : `name:${cleanName.toLowerCase()}`;
            const existing = customerSpendMap.get(key) || {
                customerId: customerId ?? null,
                name: cleanName,
                phone: cleanPhone,
                totalSpent: 0,
                tablesSpent: 0,
                cafeSpent: 0,
                visitsCount: 0
            };
            existing.totalSpent += totalAmount;
            existing.tablesSpent += tablesAmount;
            existing.cafeSpent += cafeAmount;
            existing.visitsCount += 1;
            if (!existing.phone && cleanPhone)
                existing.phone = cleanPhone;
            if ((!existing.name || existing.name === 'Guest') && cleanName !== 'Guest')
                existing.name = cleanName;
            customerSpendMap.set(key, existing);
        }
        function getOrCreateDay(dStr, rawDate) {
            if (!dailyMap.has(dStr)) {
                dailyMap.set(dStr, {
                    date: dStr,
                    rawDate,
                    tickets: 0,
                    tableRev: 0,
                    menuRev: 0,
                    poolRev: 0,
                    snookerRev: 0,
                    ps4Rev: 0,
                    cafeRev: 0,
                    drinksRev: 0,
                    cigarettesRev: 0,
                    otherMenuRev: 0,
                    creditRev: 0,
                    total: 0,
                    tableHours: 0
                });
            }
            return dailyMap.get(dStr);
        }
        // 1. Process Modern Visits
        for (const v of completedVisits) {
            if (v.customer?.phone) {
                customerPhoneSet.add(v.customer.phone.trim());
            }
            tableRevenue += v.tablesTotal || 0;
            const rawDate = new Date(v.startTime);
            const dStr = rawDate.toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric'
            });
            const day = getOrCreateDay(dStr, rawDate);
            const visitBill = v.visitTotal || ((v.tablesTotal || 0) + (v.itemsTotal || 0) + (v.customAmount || 0));
            day.tickets += 1;
            day.tableRev += (v.tablesTotal || 0);
            day.menuRev += (v.itemsTotal || 0);
            day.total += visitBill;
            recordCustomerSpend(v.customerId, v.customer?.name, v.customer?.phone, v.tablesTotal || 0, (v.itemsTotal || 0) + (v.customAmount || 0), visitBill);
            for (const tp of v.tablePlays) {
                const hours = getPlayDurationHours(tp.startTime, tp.endTime);
                day.tableHours += hours;
                const norm = normalizeGameType(tp.gameType || tp.table?.gameType);
                const rate = (0, pricing_1.getPlayHourlyRate)(tp);
                const playCost = tp.cost > 0 ? tp.cost : (hours * rate);
                if (norm === 'Pool')
                    day.poolRev += playCost;
                else if (norm === 'MidSnooker')
                    day.snookerRev += playCost;
                else if (norm === 'PS4')
                    day.ps4Rev += playCost;
            }
            for (const o of v.orders) {
                const cat = o.menuItem?.category?.toLowerCase() || '';
                const orderRev = o.price * o.quantity;
                if (cat.includes('cafe')) {
                    cafeRevenue += orderRev;
                    day.cafeRev += orderRev;
                }
                else if (cat.includes('drink') || cat.includes('cold')) {
                    drinksRevenue += orderRev;
                    day.drinksRev += orderRev;
                }
                else if (cat.includes('cigar')) {
                    cigarettesRevenue += orderRev;
                    day.cigarettesRev += orderRev;
                }
                else {
                    otherMenuRevenue += orderRev;
                    day.otherMenuRev += orderRev;
                }
                const itemName = o.menuItem?.name || 'Unknown Item';
                const existing = itemSalesMap.get(itemName) || {
                    name: itemName,
                    category: o.menuItem?.category || 'General',
                    quantity: 0,
                    revenue: 0
                };
                existing.quantity += o.quantity;
                existing.revenue += orderRev;
                itemSalesMap.set(itemName, existing);
            }
            if (v.customAmount && v.customAmount !== 0) {
                otherMenuRevenue += v.customAmount;
                day.otherMenuRev += v.customAmount;
            }
            // Credit extended in modern visit
            if (v.creditRecords && v.creditRecords.length > 0) {
                for (const cr of v.creditRecords) {
                    day.creditRev += cr.amount;
                }
            }
            else {
                const paid = v.payments?.reduce((s, p) => s + p.amount, 0) || 0;
                const unpaid = Math.max(0, (v.visitTotal || 0) - paid);
                if (unpaid > 0)
                    day.creditRev += unpaid;
            }
        }
        // 2. Process Legacy Sessions in range
        for (const ls of legacySessions) {
            if (ls.customerPhone) {
                customerPhoneSet.add(ls.customerPhone.trim());
            }
            tableRevenue += ls.tablesTotal || 0;
            const rawDate = new Date(ls.startTime);
            const dStr = rawDate.toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric'
            });
            const day = getOrCreateDay(dStr, rawDate);
            const legacyBill = ls.totalBill || ((ls.tablesTotal || 0) + (ls.itemsTotal || 0) + (ls.customAmount || 0));
            day.tickets += 1;
            day.tableRev += (ls.tablesTotal || 0);
            day.menuRev += (ls.itemsTotal || 0);
            day.total += legacyBill;
            recordCustomerSpend(ls.customerId, ls.customerName, ls.customerPhone, ls.tablesTotal || 0, (ls.itemsTotal || 0) + (ls.customAmount || 0), legacyBill);
            const plays = Array.isArray(ls.tablePlays) ? ls.tablePlays : [];
            for (const tp of plays) {
                const hours = getPlayDurationHours(tp.startTime, tp.endTime);
                day.tableHours += hours;
                const norm = normalizeGameType(tp.gameType || tp.tableName);
                const rate = norm === 'MidSnooker' ? 220 : norm === 'PS4' ? 80 : 160;
                const playCost = tp.cost > 0 ? tp.cost : (hours * rate);
                if (norm === 'Pool')
                    day.poolRev += playCost;
                else if (norm === 'MidSnooker')
                    day.snookerRev += playCost;
                else if (norm === 'PS4')
                    day.ps4Rev += playCost;
            }
            const orders = Array.isArray(ls.orders) ? ls.orders : [];
            for (const o of orders) {
                const cat = (o.category || '').toLowerCase();
                const orderRev = (o.price || 0) * (o.quantity || 1);
                if (cat.includes('cafe')) {
                    cafeRevenue += orderRev;
                    day.cafeRev += orderRev;
                }
                else if (cat.includes('drink') || cat.includes('cold')) {
                    drinksRevenue += orderRev;
                    day.drinksRev += orderRev;
                }
                else if (cat.includes('cigar')) {
                    cigarettesRevenue += orderRev;
                    day.cigarettesRev += orderRev;
                }
                else {
                    otherMenuRevenue += orderRev;
                    day.otherMenuRev += orderRev;
                }
                const itemName = o.name || 'Unknown Item';
                const existing = itemSalesMap.get(itemName) || {
                    name: itemName,
                    category: o.category || 'General',
                    quantity: 0,
                    revenue: 0
                };
                existing.quantity += (o.quantity || 1);
                existing.revenue += orderRev;
                itemSalesMap.set(itemName, existing);
            }
            if (ls.customAmount && ls.customAmount !== 0) {
                otherMenuRevenue += ls.customAmount;
                day.otherMenuRev += ls.customAmount;
            }
            // Credit extended in legacy session
            if (ls.balanceDue && ls.balanceDue > 0) {
                day.creditRev += ls.balanceDue;
            }
            else if (ls.paymentStatus === 'udhar' && ls.totalBill) {
                day.creditRev += ls.totalBill;
            }
        }
        const totalRevenue = tableRevenue + cafeRevenue + drinksRevenue + cigarettesRevenue + otherMenuRevenue;
        // Payment split (Cash vs UPI) - exclude internal wallet transfers/deductions so cash isn't double-counted
        let cash = 0;
        let upi = 0;
        for (const p of payments) {
            const method = (p.method || '').toLowerCase();
            if (p.type === 'advance_deduction' ||
                p.type === 'transferred_to_advance_balance' ||
                method === 'advance deposit' ||
                method === 'advance deposit transfer') {
                continue;
            }
            if (method.includes('upi') ||
                method.includes('qr') ||
                method.includes('online') ||
                method.includes('gpay') ||
                method.includes('phonepe') ||
                method.includes('paytm')) {
                upi += p.amount;
            }
            else {
                cash += p.amount;
            }
        }
        const totalCollected = cash + upi;
        // Aggregate Staff Management expenses (Salary + Advance + Drawer Cash) in selected period
        let staffSalaryExpense = 0;
        let staffAdvanceExpense = 0;
        let staffDrawerCashExpense = 0;
        const staffExpenseByEmp = new Map();
        for (const sp of staffPayouts) {
            const amt = Number(sp.amount) || 0;
            if (sp.type === 'salary')
                staffSalaryExpense += amt;
            else if (sp.type === 'advance')
                staffAdvanceExpense += amt;
            else if (sp.type === 'drawer_cash')
                staffDrawerCashExpense += amt;
            const existing = staffExpenseByEmp.get(sp.empId) || {
                empId: sp.empId,
                empCode: sp.employee.empCode,
                name: sp.employee.name,
                roleTitle: sp.employee.roleTitle,
                salary: 0,
                advance: 0,
                drawerCash: 0,
                total: 0,
                count: 0
            };
            if (sp.type === 'salary')
                existing.salary += amt;
            else if (sp.type === 'advance')
                existing.advance += amt;
            else if (sp.type === 'drawer_cash')
                existing.drawerCash += amt;
            existing.total += amt;
            existing.count++;
            staffExpenseByEmp.set(sp.empId, existing);
        }
        const staffExpensesTotal = Math.round((staffSalaryExpense + staffAdvanceExpense + staffDrawerCashExpense) * 100) / 100;
        const staffExpensesPayload = {
            total: staffExpensesTotal,
            salary: Math.round(staffSalaryExpense * 100) / 100,
            advance: Math.round(staffAdvanceExpense * 100) / 100,
            drawerCash: Math.round(staffDrawerCashExpense * 100) / 100,
            entriesCount: staffPayouts.length,
            netCashAfterStaffExpenses: Math.round((totalCollected - staffExpensesTotal) * 100) / 100,
            byEmployee: Array.from(staffExpenseByEmp.values())
                .map((e) => ({
                ...e,
                salary: Math.round(e.salary * 100) / 100,
                advance: Math.round(e.advance * 100) / 100,
                drawerCash: Math.round(e.drawerCash * 100) / 100,
                total: Math.round(e.total * 100) / 100
            }))
                .sort((a, b) => b.total - a.total)
        };
        // Customer metrics
        const [totalRegistered, newInPeriod] = await Promise.all([
            index_1.prisma.customer.count(),
            index_1.prisma.customer.count({
                where: { createdAt: { gte: startDate, lte: endDate } }
            })
        ]);
        const roundHours = (h) => (h > 0 && h < 0.05 ? Number(h.toFixed(2)) : Number(h.toFixed(1)));
        const dailyTrend = Array.from(dailyMap.values())
            .filter(d => d.tickets > 0 || d.total > 0 || d.creditRev > 0)
            .sort((a, b) => b.rawDate.getTime() - a.rawDate.getTime())
            .map(d => ({
            date: d.date,
            isoDate: `${d.rawDate.getFullYear()}-${String(d.rawDate.getMonth() + 1).padStart(2, '0')}-${String(d.rawDate.getDate()).padStart(2, '0')}`,
            tickets: d.tickets,
            tableRev: Math.round(d.tableRev),
            poolRev: Math.round(d.poolRev),
            snookerRev: Math.round(d.snookerRev),
            ps4Rev: Math.round(d.ps4Rev),
            menuRev: Math.round(d.cafeRev + d.drinksRev + d.cigarettesRev + d.otherMenuRev),
            cafeRev: Math.round(d.cafeRev + d.drinksRev),
            creditRev: Math.round(d.creditRev),
            total: Math.round(d.total),
            tableHours: roundHours(d.tableHours)
        }));
        // For visualization: chronological ascending (oldest to newest)
        const chartData = Array.from(dailyMap.values())
            .filter(d => d.tickets > 0 || d.total > 0 || d.creditRev > 0)
            .sort((a, b) => a.rawDate.getTime() - b.rawDate.getTime())
            .map(d => {
            const dObj = new Date(d.rawDate);
            return {
                date: dObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
                fullDate: d.date,
                isoDate: `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`,
                totalSales: Math.round(d.total),
                poolSales: Math.round(d.poolRev),
                snookerSales: Math.round(d.snookerRev),
                tableSales: Math.round(d.poolRev + d.snookerRev + d.ps4Rev),
                cafeSales: Math.round(d.cafeRev + d.drinksRev),
                foodSales: Math.round(d.cafeRev),
                drinksSales: Math.round(d.drinksRev),
                cigarettesSales: Math.round(d.cigarettesRev),
                creditSales: Math.round(d.creditRev),
                tableHours: roundHours(d.tableHours)
            };
        });
        const chartSummary = {
            totalSales: Math.round(totalRevenue),
            snookerSales: Math.round(Array.from(dailyMap.values()).reduce((s, d) => s + d.snookerRev, 0)),
            poolSales: Math.round(Array.from(dailyMap.values()).reduce((s, d) => s + d.poolRev, 0)),
            tableSales: Math.round(tableRevenue),
            cafeSales: Math.round(cafeRevenue + drinksRevenue),
            foodSales: Math.round(cafeRevenue),
            drinksSales: Math.round(drinksRevenue),
            cigarettesSales: Math.round(cigarettesRevenue),
            creditSales: Math.round(Array.from(dailyMap.values()).reduce((s, d) => s + d.creditRev, 0))
        };
        const topItems = Array.from(itemSalesMap.values())
            .sort((a, b) => b.revenue - a.revenue)
            .slice(0, 8);
        const topCustomers = Array.from(customerSpendMap.values())
            .filter(c => c.totalSpent > 0)
            .sort((a, b) => (b.totalSpent - a.totalSpent) || (b.visitsCount - a.visitsCount))
            .slice(0, 3)
            .map(c => ({
            customerId: c.customerId,
            name: c.name,
            phone: c.phone,
            totalSpent: Math.round(c.totalSpent),
            tablesSpent: Math.round(c.tablesSpent),
            cafeSpent: Math.round(c.cafeSpent),
            visitsCount: c.visitsCount
        }));
        const categoryRevenue = {
            billiards: tableRevenue,
            cafe: cafeRevenue,
            drinks: drinksRevenue,
            cigarettes: cigarettesRevenue,
            other: otherMenuRevenue
        };
        const totalVisitsCount = completedVisits.length + legacySessions.length;
        const tableHoursStatsPayload = {
            todayHours: roundHours(todayHours),
            weekHours: roundHours(weekHours),
            monthHours: roundHours(monthHours),
            periodHours: roundHours(periodHours),
            periodGamesCount: periodPlays.length,
            dailyAverageHours: roundHours(dailyAverageHours),
            byGameType: {
                pool: roundHours(byGameType.pool),
                midSnooker: roundHours(byGameType.midSnooker),
                ps4: roundHours(byGameType.ps4),
                other: roundHours(byGameType.other)
            }
        };
        res.json({
            range,
            periodLabel,
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString(),
            totalBilled: totalRevenue,
            totalCollected,
            totalRevenue,
            totalPaymentsReceived: totalCollected,
            totalTicketsCount: totalVisitsCount,
            totalVisits: totalVisitsCount,
            totalSessions: totalVisitsCount,
            uniqueCustomers: customerPhoneSet.size,
            paymentSplit: {
                cash,
                upi
            },
            categoryRevenue,
            categoryBreakdown: {
                tables: tableRevenue,
                cafe: cafeRevenue,
                coldDrinks: drinksRevenue,
                cigarettes: cigarettesRevenue,
                other: otherMenuRevenue
            },
            customerStats: {
                totalRegistered,
                newInPeriod,
                activeInPeriod: customerPhoneSet.size
            },
            tableHoursStats: tableHoursStatsPayload,
            topItems,
            topSellingItems: topItems,
            topCustomers,
            staffExpenses: staffExpensesPayload,
            dailyTrend,
            chartData,
            chartSummary
        });
    }
    catch (error) {
        console.error('Error in dashboard analytics:', error);
        res.status(500).json({ error: error.message });
    }
});
/**
 * GET /api/dashboard/floor-history
 * Chronological feed of today's live floor events (Table starts/stops, Orders, Payments with current outstanding, Credits).
 * Strictly scoped to today's IST date (00:00–23:59 IST) so yesterday's events disappear automatically the next day.
 */
router.get('/floor-history', auth_1.authenticateToken, async (_req, res) => {
    try {
        const todayStr = (0, istDate_1.getIstParts)(new Date()).dateStr;
        const dayStart = new Date(`${todayStr}T00:00:00+05:30`);
        const dayEnd = new Date(`${todayStr}T23:59:59.999+05:30`);
        const [startedPlays, stoppedPlays, orders, payments, credits] = await Promise.all([
            index_1.prisma.tablePlay.findMany({
                where: { startTime: { gte: dayStart, lte: dayEnd } },
                include: {
                    table: { select: { name: true, number: true, gameType: true } },
                    visit: {
                        select: {
                            customer: { select: { name: true, phone: true, currentCreditDue: true } }
                        }
                    }
                },
                orderBy: { startTime: 'desc' },
                take: 150
            }),
            index_1.prisma.tablePlay.findMany({
                where: { endTime: { gte: dayStart, lte: dayEnd } },
                include: {
                    table: { select: { name: true, number: true, gameType: true } },
                    visit: {
                        select: {
                            customer: { select: { name: true, phone: true, currentCreditDue: true } }
                        }
                    }
                },
                orderBy: { endTime: 'desc' },
                take: 150
            }),
            index_1.prisma.order.findMany({
                where: { createdAt: { gte: dayStart, lte: dayEnd } },
                include: {
                    menuItem: { select: { name: true, category: true } },
                    visit: {
                        select: {
                            customer: { select: { name: true, phone: true, currentCreditDue: true } }
                        }
                    }
                },
                orderBy: { createdAt: 'desc' },
                take: 200
            }),
            index_1.prisma.payment.findMany({
                where: { createdAt: { gte: dayStart, lte: dayEnd } },
                include: {
                    customer: { select: { name: true, phone: true, currentCreditDue: true } }
                },
                orderBy: { createdAt: 'desc' },
                take: 200
            }),
            index_1.prisma.creditRecord.findMany({
                where: { createdAt: { gte: dayStart, lte: dayEnd } },
                include: {
                    customer: { select: { name: true, phone: true, currentCreditDue: true } }
                },
                orderBy: { createdAt: 'desc' },
                take: 150
            })
        ]);
        const events = [];
        for (const tp of startedPlays) {
            const cust = tp.visit?.customer;
            const custName = cust?.name || 'Customer';
            const station = formatPlayStationName(tp);
            events.push({
                id: `play-start-${tp.id}`,
                category: 'table_start',
                title: 'Table Started',
                headline: `${station} started on ${custName}`,
                detail: `${tp.playerCount || 1} player${(tp.playerCount || 1) > 1 ? 's' : ''} • By ${tp.createdBy}`,
                outstanding: (0, istDate_1.round2)(cust?.currentCreditDue || 0),
                customerName: custName,
                customerPhone: cust?.phone || undefined,
                timestamp: tp.startTime.toISOString()
            });
        }
        for (const tp of stoppedPlays) {
            if (!tp.endTime)
                continue;
            const cust = tp.visit?.customer;
            const custName = cust?.name || 'Customer';
            const station = formatPlayStationName(tp);
            const mins = Math.max(0, Math.round((tp.endTime.getTime() - tp.startTime.getTime()) / 60000));
            const h = Math.floor(mins / 60);
            const m = mins % 60;
            const dur = h > 0 ? `${h}h ${m}m` : `${m}m`;
            const cost = (0, istDate_1.round2)(tp.cost || 0);
            events.push({
                id: `play-stop-${tp.id}`,
                category: 'table_stop',
                title: 'Table Stopped',
                headline: `${station} stopped on ${custName}`,
                detail: `${dur} • Table charge ₹${cost.toLocaleString('en-IN')}`,
                amount: cost,
                outstanding: (0, istDate_1.round2)(cust?.currentCreditDue || 0),
                customerName: custName,
                customerPhone: cust?.phone || undefined,
                timestamp: tp.endTime.toISOString()
            });
        }
        // Group consecutive orders on the same visit placed in a single go (within 10s) into 1 compact notification
        const ordersChron = [...orders].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        const orderBatches = [];
        for (const o of ordersChron) {
            const cust = o.visit?.customer;
            const custName = cust?.name || 'Customer';
            const itemName = o.menuItem?.name || 'Item';
            const qty = Number(o.quantity) || 1;
            const lineTotal = (0, istDate_1.round2)((Number(o.price) || 0) * qty);
            const last = orderBatches[orderBatches.length - 1];
            if (last &&
                last.visitId === o.visitId &&
                o.createdAt.getTime() - last.createdAt.getTime() <= 10_000) {
                const existingItem = last.items.find((it) => it.name === itemName);
                if (existingItem) {
                    existingItem.qty += qty;
                    existingItem.total = (0, istDate_1.round2)(existingItem.total + lineTotal);
                }
                else {
                    last.items.push({ name: itemName, qty, total: lineTotal });
                }
                last.grandTotal = (0, istDate_1.round2)(last.grandTotal + lineTotal);
                last.createdAt = o.createdAt;
            }
            else {
                orderBatches.push({
                    id: o.id,
                    visitId: o.visitId,
                    customerName: custName,
                    customerPhone: cust?.phone || undefined,
                    outstanding: (0, istDate_1.round2)(cust?.currentCreditDue || 0),
                    createdAt: o.createdAt,
                    items: [{ name: itemName, qty, total: lineTotal }],
                    grandTotal: lineTotal
                });
            }
        }
        for (const batch of orderBatches) {
            const itemLabels = batch.items.map((it) => (it.qty > 1 ? `${it.qty} × ${it.name}` : it.name));
            const totalQty = batch.items.reduce((s, it) => s + it.qty, 0);
            events.push({
                id: `order-batch-${batch.id}`,
                category: 'order',
                title: 'Ordered',
                headline: `${batch.customerName} ordered ${itemLabels.join(', ')}`,
                detail: `₹${batch.grandTotal.toLocaleString('en-IN')}${totalQty > 1 ? ` • ${totalQty} items` : ''}`,
                amount: batch.grandTotal,
                outstanding: batch.outstanding,
                customerName: batch.customerName,
                customerPhone: batch.customerPhone,
                timestamp: batch.createdAt.toISOString()
            });
        }
        let totalCollectedToday = 0;
        let paymentsCount = 0;
        const consumedCreditIds = new Set();
        for (const p of payments) {
            if (p.type === 'transferred_to_advance_balance')
                continue;
            const custName = p.customer?.name || 'Customer';
            const amt = (0, istDate_1.round2)(p.amount || 0);
            const curOutstanding = (0, istDate_1.round2)(p.customer?.currentCreditDue || 0);
            const methodLabel = p.method || 'Cash';
            const isInternalWallet = p.type === 'advance_deduction' || methodLabel.toLowerCase().includes('advance deposit');
            if (!isInternalWallet) {
                totalCollectedToday += amt;
            }
            paymentsCount++;
            // Merge a simultaneous partial credit record from the exact same visit checkout into 1 clean event
            let creditNote = '';
            if (p.visitId) {
                const pairedCredit = credits.find((cr) => !consumedCreditIds.has(cr.id) &&
                    cr.visitId === p.visitId &&
                    Math.abs(cr.createdAt.getTime() - p.createdAt.getTime()) <= 10_000);
                if (pairedCredit) {
                    consumedCreditIds.add(pairedCredit.id);
                    creditNote = ` • ₹${(0, istDate_1.round2)(pairedCredit.amount || 0).toLocaleString('en-IN')} to credit`;
                }
            }
            const title = p.type === 'credit_settlement'
                ? 'Credit Settled'
                : p.type === 'advance_deposit'
                    ? 'Advance Paid'
                    : p.type === 'advance_deduction'
                        ? 'Paid from Advance'
                        : 'Bill Paid';
            events.push({
                id: `payment-${p.id}`,
                category: 'payment',
                title,
                headline: `${custName} paid ₹${amt.toLocaleString('en-IN')}`,
                detail: `Via ${methodLabel}${creditNote} • Total Outstanding: ₹${curOutstanding.toLocaleString('en-IN')}`,
                amount: amt,
                outstanding: curOutstanding,
                customerName: custName,
                customerPhone: p.customer?.phone || undefined,
                timestamp: p.createdAt.toISOString()
            });
        }
        for (const cr of credits) {
            if (consumedCreditIds.has(cr.id))
                continue;
            const custName = cr.customer?.name || 'Customer';
            const amt = (0, istDate_1.round2)(cr.amount || 0);
            const curOutstanding = (0, istDate_1.round2)(cr.customer?.currentCreditDue || 0);
            events.push({
                id: `credit-${cr.id}`,
                category: 'credit',
                title: 'Credit',
                headline: `${custName} added ₹${amt.toLocaleString('en-IN')} to credit`,
                detail: `Total Outstanding: ₹${curOutstanding.toLocaleString('en-IN')}${cr.notes ? ` • ${cr.notes}` : ''}`,
                amount: amt,
                outstanding: curOutstanding,
                customerName: custName,
                customerPhone: cr.customer?.phone || undefined,
                timestamp: cr.createdAt.toISOString()
            });
        }
        events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        res.json({
            date: todayStr,
            summary: {
                totalEvents: events.length,
                totalCollectedToday: (0, istDate_1.round2)(totalCollectedToday),
                tablesStartedToday: startedPlays.length,
                ordersToday: orderBatches.length,
                paymentsToday: paymentsCount
            },
            events
        });
    }
    catch (error) {
        console.error('Error loading today floor history:', error);
        res.status(500).json({ error: error.message || 'Failed to load floor history' });
    }
});
exports.default = router;

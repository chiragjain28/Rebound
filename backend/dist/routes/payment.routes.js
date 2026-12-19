"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const index_1 = require("../index");
const auth_1 = require("../middleware/auth");
const websocket_1 = require("../websocket");
const customerStats_1 = require("../utils/customerStats");
const router = (0, express_1.Router)();
// Record a payment (supports active visit payment or customer/visit credit settlement)
router.post('/', auth_1.authenticateToken, async (req, res) => {
    const { visitId: rawVisitId, targetVisitId, sessionId, customerId: rawCustId, amount, method, type, surplusAction } = req.body;
    const rawFocusVisitId = targetVisitId || rawVisitId || sessionId;
    const payAmount = Math.round(parseFloat(amount) * 100) / 100;
    if (isNaN(payAmount) || payAmount <= 0 || !method) {
        return res.status(400).json({ error: 'Valid amount and method are required' });
    }
    try {
        let customerId = rawCustId ? parseInt(rawCustId) : null;
        let visit = null;
        if (rawFocusVisitId) {
            visit = await index_1.prisma.visit.findUnique({
                where: { id: rawFocusVisitId },
                include: {
                    payments: true,
                    orders: true,
                    tablePlays: true,
                    customer: true
                }
            });
            if (!visit) {
                return res.status(404).json({ error: 'Visit not found' });
            }
            if (!customerId)
                customerId = visit.customerId;
        }
        if (!customerId) {
            return res.status(400).json({ error: 'customerId or visitId is required' });
        }
        const isCreditSettlement = type === 'credit_settlement' || (visit && visit.status === 'completed');
        if (isCreditSettlement) {
            // Settle unpaid CreditRecords (prioritizing target visit's credits if specified, then FIFO)
            const result = await index_1.prisma.$transaction(async (tx) => {
                const unpaidCredits = await tx.creditRecord.findMany({
                    where: { customerId: customerId, status: 'unpaid' },
                    orderBy: { createdAt: 'asc' }
                });
                const orderedCredits = rawFocusVisitId
                    ? [
                        ...unpaidCredits.filter(c => c.visitId === rawFocusVisitId),
                        ...unpaidCredits.filter(c => c.visitId !== rawFocusVisitId)
                    ]
                    : unpaidCredits;
                let remainingToSettle = payAmount;
                let actuallySettled = 0;
                const touchedVisitIds = new Set();
                for (const cr of orderedCredits) {
                    if (remainingToSettle <= 0)
                        break;
                    const due = Math.max(0, Math.round((cr.amount - cr.settledAmount) * 100) / 100);
                    if (due <= 0) {
                        await tx.creditRecord.update({
                            where: { id: cr.id },
                            data: { status: 'paid', settledAmount: cr.amount }
                        });
                        if (cr.visitId)
                            touchedVisitIds.add(cr.visitId);
                        continue;
                    }
                    const toSettle = Math.min(remainingToSettle, due);
                    const newSettled = Math.round((cr.settledAmount + toSettle) * 100) / 100;
                    const isPaid = newSettled >= cr.amount;
                    await tx.creditRecord.update({
                        where: { id: cr.id },
                        data: {
                            settledAmount: isPaid ? cr.amount : newSettled,
                            status: isPaid ? 'paid' : 'unpaid'
                        }
                    });
                    if (cr.visitId)
                        touchedVisitIds.add(cr.visitId);
                    remainingToSettle = Math.max(0, Math.round((remainingToSettle - toSettle) * 100) / 100);
                    actuallySettled = Math.round((actuallySettled + toSettle) * 100) / 100;
                }
                if (actuallySettled <= 0 && !(remainingToSettle > 0 && surplusAction === 'carry_forward')) {
                    throw new Error('No unpaid credit balance found to settle');
                }
                let createdPayment = null;
                if (actuallySettled > 0) {
                    createdPayment = await tx.payment.create({
                        data: {
                            customerId: customerId,
                            visitId: null,
                            amount: actuallySettled,
                            method,
                            type: 'credit_settlement'
                        }
                    });
                }
                if (remainingToSettle > 0 && surplusAction === 'carry_forward') {
                    await tx.customer.update({
                        where: { id: customerId },
                        data: { advanceBalance: { increment: remainingToSettle } }
                    });
                    const depositPayment = await tx.payment.create({
                        data: {
                            customerId: customerId,
                            visitId: null,
                            amount: remainingToSettle,
                            method,
                            type: 'advance_deposit'
                        }
                    });
                    if (!createdPayment)
                        createdPayment = depositPayment;
                }
                for (const vId of touchedVisitIds) {
                    await (0, customerStats_1.syncVisitBalanceFromCredits)(tx, vId);
                }
                await (0, customerStats_1.recalculateCustomerStats)(customerId, tx);
                // Bump any active visit for this customer so recent settlement moves them up
                await tx.visit.updateMany({
                    where: { customerId: customerId, status: 'active' },
                    data: { updatedAt: new Date() }
                });
                return createdPayment;
            });
            (0, websocket_1.broadcast)({ type: 'PAYMENT_RECORD', payment: result, visitId: rawFocusVisitId });
            return res.status(201).json(result);
        }
        // Active visit payment flow (e.g., advance/partial payment while visit is active)
        const payment = await index_1.prisma.$transaction(async (tx) => {
            const created = await tx.payment.create({
                data: {
                    customerId: customerId,
                    visitId: visit ? visit.id : null,
                    amount: payAmount,
                    method,
                    type: type || 'visit_payment'
                }
            });
            if (visit) {
                const allPayments = await tx.payment.findMany({ where: { visitId: visit.id } });
                const totalPaidForVisit = allPayments
                    .filter(p => p.type !== 'credit_settlement' && p.type !== 'advance_deposit')
                    .reduce((sum, p) => sum + p.amount, 0);
                const balanceDue = Math.max(0, visit.visitTotal - totalPaidForVisit);
                let paymentStatus = visit.paymentStatus;
                if (balanceDue === 0) {
                    paymentStatus = 'paid';
                }
                else if (totalPaidForVisit > 0) {
                    paymentStatus = 'partially_paid';
                }
                await tx.visit.update({
                    where: { id: visit.id },
                    data: {
                        paidAmount: totalPaidForVisit,
                        balanceDue,
                        paymentStatus
                    }
                });
                // If payment exceeds visit total, apply excess to customer's unpaid credit records
                let excess = Math.round((totalPaidForVisit - visit.visitTotal) * 100) / 100;
                if (excess > 0) {
                    const unpaidCredits = await tx.creditRecord.findMany({
                        where: {
                            customerId: customerId,
                            status: 'unpaid',
                            OR: [
                                { visitId: null },
                                { visitId: { not: visit.id } }
                            ]
                        },
                        orderBy: { createdAt: 'asc' }
                    });
                    for (const cr of unpaidCredits) {
                        if (excess <= 0)
                            break;
                        const due = cr.amount - cr.settledAmount;
                        if (excess >= due) {
                            excess = Math.round((excess - due) * 100) / 100;
                            await tx.creditRecord.update({
                                where: { id: cr.id },
                                data: { status: 'paid', settledAmount: cr.amount }
                            });
                        }
                        else {
                            await tx.creditRecord.update({
                                where: { id: cr.id },
                                data: { settledAmount: Math.round((cr.settledAmount + excess) * 100) / 100 }
                            });
                            excess = 0;
                        }
                        if (cr.visitId) {
                            await (0, customerStats_1.syncVisitBalanceFromCredits)(tx, cr.visitId);
                        }
                    }
                }
            }
            await (0, customerStats_1.recalculateCustomerStats)(customerId, tx);
            return created;
        });
        (0, websocket_1.broadcast)({ type: 'PAYMENT_RECORD', payment, visitId: rawFocusVisitId });
        res.status(201).json(payment);
    }
    catch (error) {
        console.error('Error recording payment:', error);
        if (error.message === 'No unpaid credit balance found to settle') {
            return res.status(400).json({ error: error.message });
        }
        res.status(500).json({ error: error.message });
    }
});
exports.default = router;

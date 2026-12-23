import { prisma } from '../index';
import { syncVisitBalanceFromCredits } from '../utils/customerStats';

export interface ReconciliationResult {
  settledAmount: number;
  advanceBalance: number;
  currentCreditDue: number;
}

/**
 * Reconciles a customer's pre-paid wallet (advanceBalance) against their outstanding debts (unpaid CreditRecords).
 *
 * Core Business Invariant:
 * A customer CANNOT simultaneously hold an advance deposit and outstanding debt (Udhar).
 * Any positive balance in advanceBalance MUST immediately extinguish unpaid CreditRecords.
 * - If advanceBalance >= unpaid debt: debt is wiped out completely (0); remainder stays in advanceBalance.
 * - If advanceBalance < unpaid debt: advanceBalance is depleted to 0; debt is reduced by advanceBalance.
 */
export async function reconcileCustomerWallet(
  customerId: number,
  client?: any
): Promise<ReconciliationResult> {
  const db = client || prisma;

  return await db.$transaction(async (tx: any) => {
    const customer = await tx.customer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true, advanceBalance: true, currentCreditDue: true }
    });

    if (!customer) {
      return { settledAmount: 0, advanceBalance: 0, currentCreditDue: 0 };
    }

    // Fetch all unpaid credit records ordered by oldest first
    const unpaidCredits = await tx.creditRecord.findMany({
      where: { customerId: customer.id, status: 'unpaid' },
      orderBy: { createdAt: 'asc' }
    });

    const totalUnpaidDue = unpaidCredits.reduce(
      (sum: number, cr: any) => sum + Math.max(0, cr.amount - (cr.settledAmount || 0)),
      0
    );

    let wallet = Math.max(0, Math.round((customer.advanceBalance || 0) * 100) / 100);

    if (wallet <= 0 || unpaidCredits.length === 0 || totalUnpaidDue <= 0) {
      // Invariant already holds or no overlap. Ensure customer.currentCreditDue is accurate.
      const accurateDue = Math.round(totalUnpaidDue * 100) / 100;
      if (customer.currentCreditDue !== accurateDue) {
        await tx.customer.update({
          where: { id: customer.id },
          data: { currentCreditDue: accurateDue }
        });
      }
      return {
        settledAmount: 0,
        advanceBalance: wallet,
        currentCreditDue: accurateDue
      };
    }

    // Reconcile: consume wallet to pay down unpaid credits
    let availableWallet = wallet;
    let totalSettled = 0;

    for (const cr of unpaidCredits) {
      if (availableWallet <= 0) break;

      const due = Math.max(0, Math.round((cr.amount - (cr.settledAmount || 0)) * 100) / 100);
      if (due <= 0) {
        await tx.creditRecord.update({
          where: { id: cr.id },
          data: { status: 'paid', settledAmount: cr.amount }
        });
        continue;
      }

      const toSettle = Math.min(availableWallet, due);
      const newSettledAmount = Math.round(((cr.settledAmount || 0) + toSettle) * 100) / 100;
      const isPaid = newSettledAmount >= cr.amount;

      await tx.creditRecord.update({
        where: { id: cr.id },
        data: {
          settledAmount: newSettledAmount,
          status: isPaid ? 'paid' : 'unpaid'
        }
      });

      // Record credit settlement payment (visitId: null so it is not misattributed to the debt origin visit's checkout)
      await tx.payment.create({
        data: {
          customerId: customer.id,
          visitId: null,
          amount: toSettle,
          method: 'Advance Deposit Transfer',
          type: 'credit_settlement'
        }
      });

      availableWallet = Math.max(0, Math.round((availableWallet - toSettle) * 100) / 100);
      totalSettled = Math.round((totalSettled + toSettle) * 100) / 100;

      if (cr.visitId) {
        await syncVisitBalanceFromCredits(tx, cr.visitId);
      }
    }

    const remainingDebt = Math.max(0, Math.round((totalUnpaidDue - totalSettled) * 100) / 100);
    const finalWallet = Math.max(0, availableWallet);

    await tx.customer.update({
      where: { id: customer.id },
      data: {
        advanceBalance: finalWallet,
        currentCreditDue: remainingDebt
      }
    });

    console.log(
      `[WALLET RECONCILED] Customer #${customer.id} (${customer.name}): Settled ₹${totalSettled.toFixed(2)} udhar from wallet. Remaining Wallet: ₹${finalWallet.toFixed(2)}, Remaining Udhar: ₹${remainingDebt.toFixed(2)}`
    );

    return {
      settledAmount: totalSettled,
      advanceBalance: finalWallet,
      currentCreditDue: remainingDebt
    };
  });
}

/**
 * Applies incoming advance money (deposit or surplus) towards any outstanding debts first.
 * Returns how much was used to settle debt, and how much is remaining for wallet/visit.
 */
export async function applyAdvanceTowardsDebt(
  customerId: number,
  incomingAdvance: number,
  method: string = 'Cash',
  client?: any,
  collectingVisitId: string | null = null
): Promise<{ settledDebt: number; remainingAdvance: number }> {
  const db = client || prisma;
  const numAdvance = Math.max(0, Math.round(incomingAdvance * 100) / 100);
  if (numAdvance <= 0) {
    return { settledDebt: 0, remainingAdvance: 0 };
  }

  const unpaidCredits = await db.creditRecord.findMany({
    where: { customerId, status: 'unpaid' },
    orderBy: { createdAt: 'asc' }
  });

  if (unpaidCredits.length === 0) {
    return { settledDebt: 0, remainingAdvance: numAdvance };
  }

  let fundsLeft = numAdvance;
  let settledDebt = 0;

  for (const cr of unpaidCredits) {
    if (fundsLeft <= 0) break;

    const due = Math.max(0, Math.round((cr.amount - (cr.settledAmount || 0)) * 100) / 100);
    if (due <= 0) {
      await db.creditRecord.update({
        where: { id: cr.id },
        data: { status: 'paid', settledAmount: cr.amount }
      });
      continue;
    }

    const toSettle = Math.min(fundsLeft, due);
    const newSettledAmount = Math.round(((cr.settledAmount || 0) + toSettle) * 100) / 100;
    const isPaid = newSettledAmount >= cr.amount;

    await db.creditRecord.update({
      where: { id: cr.id },
      data: {
        settledAmount: newSettledAmount,
        status: isPaid ? 'paid' : 'unpaid'
      }
    });

    await db.payment.create({
      data: {
        customerId,
        visitId: collectingVisitId,
        amount: toSettle,
        method: method || 'Cash',
        type: 'credit_settlement'
      }
    });

    fundsLeft = Math.max(0, Math.round((fundsLeft - toSettle) * 100) / 100);
    settledDebt = Math.round((settledDebt + toSettle) * 100) / 100;

    if (cr.visitId) {
      await syncVisitBalanceFromCredits(db, cr.visitId);
    }
  }

  // Recalculate remaining total debt on customer record
  const remainingCredits = await db.creditRecord.findMany({
    where: { customerId, status: 'unpaid' }
  });
  const newCurrentDebt = remainingCredits.reduce(
    (sum: number, c: any) => sum + Math.max(0, c.amount - (c.settledAmount || 0)),
    0
  );

  await db.customer.update({
    where: { id: customerId },
    data: { currentCreditDue: Math.round(newCurrentDebt * 100) / 100 }
  });

  return {
    settledDebt,
    remainingAdvance: fundsLeft
  };
}

/**
 * Startup self-healing sweep: Reconciles all customers who currently have both advanceBalance > 0
 * and unpaid credit records.
 */
export async function reconcileAllCustomers(): Promise<number> {
  try {
    const overlappingCustomers = await prisma.customer.findMany({
      where: {
        advanceBalance: { gt: 0 },
        creditRecords: { some: { status: 'unpaid' } }
      },
      select: { id: true, name: true, advanceBalance: true }
    });

    if (overlappingCustomers.length === 0) {
      return 0;
    }

    console.log(
      `[WALLET RECONCILIATION] Found ${overlappingCustomers.length} customer(s) with overlapping advance balance and udhar. Starting self-healing reconciliation...`
    );

    let count = 0;
    for (const cust of overlappingCustomers) {
      try {
        await reconcileCustomerWallet(cust.id);
        count++;
      } catch (err: any) {
        console.error(`[WALLET RECONCILIATION] Failed to reconcile customer #${cust.id}:`, err.message);
      }
    }

    console.log(`[WALLET RECONCILIATION] Successfully reconciled ${count} customer(s).`);
    return count;
  } catch (error: any) {
    console.error('[WALLET RECONCILIATION] Error during startup reconciliation sweep:', error.message);
    return 0;
  }
}

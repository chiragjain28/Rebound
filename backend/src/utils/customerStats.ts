import { prisma } from '../index';

/**
 * Computes a customer's real net cash/UPI lifetimePaid from the Payment table.
 * Excludes internal wallet movements that do not represent external money paid:
 * - 'advance_deduction' (already counted when deposited)
 * - 'transferred_to_advance_balance' (internal transfer into wallet, not a refund)
 * - 'credit_settlement' with method 'Advance Deposit Transfer' (wallet-to-debt transfer)
 */
export async function computeRealLifetimePaid(customerId: number, db: any = prisma): Promise<number> {
  const rows = await db.$queryRaw<any[]>`
    SELECT COALESCE(SUM(amount), 0) AS lifetime_paid
    FROM "Payment"
    WHERE "customerId" = ${customerId}
      AND type NOT IN ('advance_deduction', 'transferred_to_advance_balance')
      AND NOT (type = 'credit_settlement' AND method = 'Advance Deposit Transfer')
  `;
  const val = rows && rows.length > 0 ? Number(rows[0].lifetime_paid) || 0 : 0;
  return Math.round(val * 100) / 100;
}

/**
 * Keeps Visit.balanceDue and Visit.paymentStatus in sync with its CreditRecords.
 * Note: Visit.paidAmount tracks direct visit-checkout payments; remaining balance
 * is derived from unpaid CreditRecords when CreditRecords exist for the visit.
 */
export async function syncVisitBalanceFromCredits(tx: any, visitId: string): Promise<void> {
  const visit = await tx.visit.findUnique({
    where: { id: visitId },
    include: { creditRecords: true }
  });
  if (!visit || !visit.creditRecords || visit.creditRecords.length === 0) return;

  const unpaidDue = visit.creditRecords
    .filter((cr: any) => cr.status === 'unpaid')
    .reduce((sum: number, cr: any) => sum + Math.max(0, cr.amount - (cr.settledAmount || 0)), 0);

  const settledFromCredits = visit.creditRecords
    .reduce((sum: number, cr: any) => sum + (cr.settledAmount || 0), 0);

  const roundedDue = Math.round(unpaidDue * 100) / 100;
  const totalCovered = (visit.paidAmount || 0) + settledFromCredits;

  let paymentStatus = visit.paymentStatus;
  if (visit.status === 'completed') {
    if (roundedDue === 0) {
      paymentStatus = 'paid';
    } else if (totalCovered > 0) {
      paymentStatus = 'partially_paid';
    } else {
      paymentStatus = 'credit';
    }
  }

  await tx.visit.update({
    where: { id: visitId },
    data: {
      balanceDue: roundedDue,
      paymentStatus
    }
  });
}

/**
 * Computes a customer's canonical lifetimeSpend across:
 * - Billed Visit + LegacySession totals + standalone manual CreditRecords (visitId IS NULL, non-legacy-archive)
 * - Real Cash/UPI paid (excluding unused advance wallet balance) + remaining unpaid credit due
 * Taking GREATEST/Math.max ensures historical standalone Udhars / unbilled counter payments are logged without double-counting.
 */
export async function recalculateCustomerStats(
  customerId: number,
  db: any = prisma
): Promise<{ currentCreditDue: number; lifetimeSpend: number; lifetimePaid: number }> {
  const [creditRows, visitRows, legacyRows, manualCreditRows, customerRow, lifetimePaid] = await Promise.all([
    db.$queryRaw<any[]>`
      SELECT COALESCE(SUM(amount - "settledAmount"), 0) AS current_credit_due
      FROM "CreditRecord"
      WHERE "customerId" = ${customerId} AND status = 'unpaid'
    `,
    db.$queryRaw<any[]>`
      SELECT COALESCE(SUM("visitTotal"), 0) AS visit_spend
      FROM "Visit"
      WHERE "customerId" = ${customerId}
    `,
    db.$queryRaw<any[]>`
      SELECT COALESCE(SUM("totalBill"), 0) AS legacy_spend
      FROM "LegacySession"
      WHERE "customerId" = ${customerId}
    `,
    db.$queryRaw<any[]>`
      SELECT COALESCE(SUM(amount), 0) AS manual_credit_spend
      FROM "CreditRecord"
      WHERE "customerId" = ${customerId}
        AND "visitId" IS NULL
        AND COALESCE(notes, '') <> 'Historical Opening Udhar'
    `,
    db.customer.findUnique({
      where: { id: customerId },
      select: { advanceBalance: true }
    }),
    computeRealLifetimePaid(customerId, db)
  ]);

  const currentCreditDue = Math.round((Number(creditRows?.[0]?.current_credit_due) || 0) * 100) / 100;
  const visitSpend = Number(visitRows?.[0]?.visit_spend) || 0;
  const legacySpend = Number(legacyRows?.[0]?.legacy_spend) || 0;
  const manualCreditSpend = Number(manualCreditRows?.[0]?.manual_credit_spend) || 0;
  const advanceBalance = Number(customerRow?.advanceBalance) || 0;

  const billedSpend = visitSpend + legacySpend + manualCreditSpend;
  const settledPlusDueSpend = Math.max(0, lifetimePaid - advanceBalance) + currentCreditDue;
  const lifetimeSpend = Math.round(Math.max(billedSpend, settledPlusDueSpend) * 100) / 100;

  await db.customer.update({
    where: { id: customerId },
    data: {
      currentCreditDue,
      lifetimeSpend,
      lifetimePaid
    }
  });

  return { currentCreditDue, lifetimeSpend, lifetimePaid };
}

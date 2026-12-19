import { prisma } from '../index';

type DbLike = typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export function isCigaretteCategory(category?: string | null): boolean {
  return (category || '').toLowerCase().includes('cigar');
}

/**
 * Ensure every active MenuItem in the Cigarettes category has a CigaretteStock row.
 */
export async function syncCigaretteStockItems(db: DbLike): Promise<void> {
  const cigMenuItems = await db.menuItem.findMany({
    where: {
      isActive: true,
      category: { contains: 'cigar', mode: 'insensitive' }
    },
    select: { id: true }
  });

  if (cigMenuItems.length === 0) return;

  const existing = await db.cigaretteStock.findMany({
    select: { menuItemId: true }
  });
  const existingSet = new Set(existing.map((e) => e.menuItemId));

  const missing = cigMenuItems.filter((m) => !existingSet.has(m.id));
  if (missing.length === 0) return;

  await db.cigaretteStock.createMany({
    data: missing.map((m) => ({
      menuItemId: m.id,
      sticksPerPacket: 10,
      totalSticks: 0
    })),
    skipDuplicates: true
  });
}

/**
 * Automatically decrement/increment CigaretteStock on POS order creation ('SALE') or cancellation ('RETURN').
 * Because stock is tracked in totalSticks (`packets = floor(totalSticks / sticksPerPacket)`, `loose = totalSticks % sticksPerPacket`),
 * selling 10 cigarettes from a 10-stick box automatically removes 1 full packet from stock.
 */
export async function adjustCigaretteStockForOrderItems(
  db: DbLike,
  items: Array<{ menuItemId: number; quantity: number }>,
  mode: 'SALE' | 'RETURN',
  recordedBy: string,
  note: string
): Promise<void> {
  const cleanItems = items
    .map((i) => ({
      menuItemId: parseInt(String(i.menuItemId), 10),
      quantity: parseInt(String(i.quantity), 10)
    }))
    .filter((i) => !isNaN(i.menuItemId) && i.menuItemId > 0 && !isNaN(i.quantity) && i.quantity > 0);

  if (cleanItems.length === 0) return;

  const menuItems = await db.menuItem.findMany({
    where: { id: { in: Array.from(new Set(cleanItems.map((i) => i.menuItemId))) } },
    select: { id: true, name: true, category: true }
  });
  const cigMenuMap = new Map(
    menuItems.filter((m) => isCigaretteCategory(m.category)).map((m) => [m.id, m])
  );

  if (cigMenuMap.size === 0) return;

  // Merge quantities by menuItemId in case duplicate item IDs were sent
  const qtyByMenuId = new Map<number, number>();
  for (const item of cleanItems) {
    if (!cigMenuMap.has(item.menuItemId)) continue;
    qtyByMenuId.set(item.menuItemId, (qtyByMenuId.get(item.menuItemId) || 0) + item.quantity);
  }

  for (const [menuItemId, qty] of qtyByMenuId.entries()) {
    const stock = await db.cigaretteStock.upsert({
      where: { menuItemId },
      create: { menuItemId, sticksPerPacket: 10, totalSticks: 0 },
      update: {}
    });

    const sticksBefore = stock.totalSticks;
    const sticksAfter =
      mode === 'SALE' ? Math.max(0, sticksBefore - qty) : sticksBefore + qty;
    const sticksDelta = sticksAfter - sticksBefore;

    await db.cigaretteStock.update({
      where: { id: stock.id },
      data: { totalSticks: sticksAfter }
    });

    await db.cigaretteStockLog.create({
      data: {
        stockId: stock.id,
        type: mode,
        sticksDelta,
        sticksBefore,
        sticksAfter,
        note,
        recordedBy
      }
    });
  }
}

/**
 * Deletes a CigarettePurchase, removes its linked BusinessExpense row,
 * and subtracts back the sticks that purchase had added.
 */
export async function deleteCigarettePurchaseWithRollback(
  db: DbLike,
  purchaseId: number,
  recordedBy: string
): Promise<boolean> {
  const purchase = await db.cigarettePurchase.findUnique({
    where: { id: purchaseId },
    include: { items: true }
  });
  if (!purchase) return false;

  for (const item of purchase.items) {
    if (item.sticksAdded <= 0) continue;
    const stock = await db.cigaretteStock.findUnique({
      where: { menuItemId: item.menuItemId }
    });
    if (!stock) continue;

    const sticksBefore = stock.totalSticks;
    const sticksAfter = Math.max(0, sticksBefore - item.sticksAdded);
    await db.cigaretteStock.update({
      where: { id: stock.id },
      data: { totalSticks: sticksAfter }
    });

    await db.cigaretteStockLog.create({
      data: {
        stockId: stock.id,
        type: 'ADJUSTMENT',
        sticksDelta: sticksAfter - sticksBefore,
        sticksBefore,
        sticksAfter,
        note: `Removed purchase bill #${purchaseId}`,
        recordedBy
      }
    });
  }

  await db.businessExpense.deleteMany({
    where: { cigarettePurchaseId: purchaseId }
  });

  await db.cigarettePurchase.delete({
    where: { id: purchaseId }
  });

  return true;
}

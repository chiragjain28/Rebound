import { Router } from 'express';
import { prisma } from '../index';
import { authenticateToken } from '../middleware/auth';
import { broadcast } from '../websocket';
import {
  lockTableForAssignment,
  getTableAssignmentErrorStatus,
  TableAssignmentError
} from '../utils/tableLock';
import { resolveValidStaffUsername } from '../utils/staff';

const router = Router();

// Get all tables
router.get('/', authenticateToken, async (req, res) => {
  try {
    const [tables, activePlays] = await Promise.all([
      prisma.table.findMany({
        orderBy: [
          { gameType: 'asc' },
          { number: 'asc' }
        ]
      }),
      prisma.tablePlay.findMany({
        where: { endTime: null },
        select: { tableId: true }
      })
    ]);

    const activeTableIds = new Set(activePlays.map(tp => tp.tableId).filter(Boolean));
    for (const t of tables) {
      const shouldBeOccupied = activeTableIds.has(t.id);
      if ((t.status === 'occupied') !== shouldBeOccupied) {
        t.status = shouldBeOccupied ? 'occupied' : 'available';
        prisma.table.update({
          where: { id: t.id },
          data: { status: t.status }
        }).catch(err => console.error(`Error auto-healing table ${t.id}:`, err));
      }
    }

    res.json(tables);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Assign a table directly to an existing or new customer
router.post('/:id/assign', authenticateToken, async (req: any, res) => {
  try {
    const tableId = parseInt(req.params.id);
    const { customerId, customerName, customerPhone, playerCount, startTime, endTime } = req.body;

    const { customer, visit, tablePlay, updatedTable } = await prisma.$transaction(async (tx) => {
      const staffUsername = await resolveValidStaffUsername(tx, req.user?.username);
      // 1. Lock the Table row and atomically verify no active TablePlay exists
      const table = await lockTableForAssignment(tx, tableId);

      // 2. Identify or create customer inside the transaction
      let customer: any = null;
      if (customerId) {
        customer = await tx.customer.findUnique({
          where: { id: parseInt(customerId) }
        });
      }

      if (!customer) {
        if (!customerName || !customerName.trim()) {
          throw new TableAssignmentError('Customer name is required', 400);
        }

        const trimmedName = customerName.trim();
        const trimmedPhone = customerPhone ? customerPhone.trim().replace(/\D/g, '') : '';

        if (trimmedPhone && trimmedPhone.length >= 10) {
          customer = await tx.customer.findUnique({
            where: { phone: trimmedPhone }
          });
        }

        if (!customer) {
          customer = await tx.customer.findFirst({
            where: { name: { equals: trimmedName, mode: 'insensitive' } }
          });
        }

        if (!customer) {
          const parts = trimmedName.split(/\s+/);
          const firstName = parts[0] || trimmedName;
          const lastName = parts.slice(1).join(' ') || '';
          const finalPhone = (trimmedPhone && trimmedPhone.length >= 10)
            ? trimmedPhone
            : `WALK-${Date.now().toString().slice(-6)}`;

          customer = await tx.customer.create({
            data: {
              firstName,
              lastName,
              name: trimmedName,
              phone: finalPhone
            }
          });
        }
      }

      // 3. Find active visit or create new one for this customer
      let visit = await tx.visit.findFirst({
        where: {
          customerId: customer.id,
          status: 'active'
        }
      });

      const now = new Date();
      let playStart = now;
      if (startTime) {
        const parsedStart = new Date(startTime);
        if (!isNaN(parsedStart.getTime())) {
          playStart = parsedStart;
        }
      }

      const parsedPlayerCount = table.gameType === 'PS4'
        ? Math.max(1, Math.min(4, parseInt(playerCount) || 1))
        : 1;

      let playEnd: Date | null = null;
      let finalCost = 0;
      if (endTime) {
        const parsedEnd = new Date(endTime);
        if (!isNaN(parsedEnd.getTime()) && parsedEnd.getTime() > playStart.getTime()) {
          playEnd = parsedEnd;
          const durationMinutes = Math.max(1, (playEnd.getTime() - playStart.getTime()) / 60000);
          let rate = Number(table.ratePerHour) || (table.gameType === 'MidSnooker' ? 220 : 160);
          if (table.gameType === 'PS4') {
            rate = parsedPlayerCount === 1 ? 80 : parsedPlayerCount === 2 ? 150 : 200;
          }
          finalCost = Math.round((durationMinutes / 60) * rate);
        }
      }

      const isFinished = Boolean(playEnd && playEnd.getTime() <= now.getTime());

      if (!visit) {
        const pad = (n: number) => n.toString().padStart(2, '0');
        const timestamp = `${pad(now.getDate())}${pad(now.getMonth() + 1)}${now.getFullYear()}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const cleanName = customer.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        const visitId = `${timestamp}_${cleanName}`;

        visit = await tx.visit.create({
          data: {
            id: visitId,
            customerId: customer.id,
            staffUsername,
            startTime: playStart < now ? playStart : now,
            status: 'active'
          }
        });

        await tx.customer.update({
          where: { id: customer.id },
          data: { totalVisits: { increment: 1 } }
        });
      }

      // 4. Create table play record and mark table occupied
      const tablePlay = await tx.tablePlay.create({
        data: {
          visitId: visit.id,
          tableId: table.id,
          gameType: table.gameType,
          playerCount: parsedPlayerCount,
          startTime: playStart,
          endTime: playEnd,
          cost: finalCost,
          createdBy: staffUsername
        },
        include: { table: true }
      });

      const updatedTable = await tx.table.update({
        where: { id: table.id },
        data: { status: isFinished ? 'available' : 'occupied' }
      });

      const updatedVisit = isFinished && finalCost > 0
        ? await tx.visit.update({
            where: { id: visit.id },
            data: {
              tablesTotal: { increment: finalCost },
              visitTotal: { increment: finalCost },
              balanceDue: { increment: finalCost }
            }
          })
        : await tx.visit.update({
            where: { id: visit.id },
            data: { updatedAt: new Date() }
          });

      return { customer, visit: updatedVisit, tablePlay, updatedTable };
    });

    broadcast({ type: 'TABLE_UPDATE', table: updatedTable });
    broadcast({ type: 'TABLE_PLAY_START', play: tablePlay, visitId: visit.id });
    broadcast({ type: 'VISIT_UPDATE', visit, session: visit });

    res.status(200).json({
      success: true,
      customer,
      visit,
      session: visit,
      tablePlay,
      table: updatedTable
    });
  } catch (error: any) {
    const { status, message } = getTableAssignmentErrorStatus(error);
    if (status >= 500) {
      console.error('Error assigning table:', error);
    }
    res.status(status).json({ error: message });
  }
});

// Create a single table (supports custom name/label)
router.post('/', authenticateToken, async (req, res) => {
  try {
    const { number, gameType, name, ratePerHour } = req.body;
    if (!number || !gameType) {
      return res.status(400).json({ error: 'Table number and gameType are required' });
    }

    const tableNum = parseInt(number);
    if (isNaN(tableNum) || tableNum <= 0) {
      return res.status(400).json({ error: 'Table number must be a positive number (e.g., 1, 2, 3)' });
    }

    // Check if table already exists (unique constraint on gameType + number)
    const existing = await prisma.table.findUnique({
      where: {
        gameType_number: {
          gameType,
          number: tableNum
        }
      }
    });

    if (existing) {
      const highestTable = await prisma.table.findFirst({
        where: { gameType },
        orderBy: { number: 'desc' }
      });
      const nextNum = (highestTable?.number || 0) + 1;
      return res.status(400).json({
        error: `${gameType} Table ${tableNum} already exists in your lounge! Next available number is Table ${nextNum}.`
      });
    }

    const customName = typeof name === 'string' && name.trim() ? name.trim() : null;
    const parsedRate = (ratePerHour !== undefined && ratePerHour !== null && !isNaN(parseFloat(ratePerHour)) && parseFloat(ratePerHour) >= 0)
      ? parseFloat(ratePerHour)
      : null;

    const table = await prisma.table.create({
      data: {
        number: tableNum,
        name: customName,
        gameType,
        ratePerHour: parsedRate,
        status: 'available'
      }
    });

    broadcast({ type: 'TABLE_UPDATE', table });
    res.status(201).json(table);
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(400).json({
        error: `${req.body.gameType || 'This'} Table ${req.body.number} already exists! Please pick a different table number.`
      });
    }
    console.error('Error creating table:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update / Rename a table (custom name or number)
router.patch('/:id', authenticateToken, async (req, res) => {
  try {
    const tableId = parseInt(req.params.id);
    if (isNaN(tableId)) {
      return res.status(400).json({ error: 'Invalid table ID' });
    }

    const existing = await prisma.table.findUnique({
      where: { id: tableId }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Table not found' });
    }

    // Restriction: Cannot modify table name, number, or price while running / occupied
    const activePlay = await prisma.tablePlay.findFirst({
      where: { tableId, endTime: null }
    });

    if (existing.status === 'occupied' || activePlay) {
      const displayName = existing.name || `${existing.gameType} Table ${existing.number}`;
      return res.status(400).json({
        error: `Cannot modify table "${displayName}" while a game is actively running on it! Please finish or switch the game before making changes.`
      });
    }

    const { name, number, ratePerHour } = req.body;
    const updateData: any = {};

    if (name !== undefined) {
      updateData.name = typeof name === 'string' && name.trim() ? name.trim() : null;
    }

    if (ratePerHour !== undefined) {
      const parsedRate = (ratePerHour !== null && !isNaN(parseFloat(ratePerHour)) && parseFloat(ratePerHour) >= 0)
        ? parseFloat(ratePerHour)
        : null;
      updateData.ratePerHour = parsedRate;
    }

    if (number !== undefined) {
      const tableNum = parseInt(number);
      if (!isNaN(tableNum) && tableNum > 0 && tableNum !== existing.number) {
        const conflict = await prisma.table.findUnique({
          where: {
            gameType_number: {
              gameType: existing.gameType,
              number: tableNum
            }
          }
        });
        if (conflict && conflict.id !== tableId) {
          return res.status(400).json({
            error: `${existing.gameType} Table ${tableNum} already exists in your lounge!`
          });
        }
        updateData.number = tableNum;
      }
    }

    const updated = await prisma.table.update({
      where: { id: tableId },
      data: updateData
    });

    broadcast({ type: 'TABLE_UPDATE', table: updated });
    res.json(updated);
  } catch (error: any) {
    console.error('Error updating table:', error);
    res.status(500).json({ error: error.message });
  }
});

// Delete a table from the database
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const tableId = parseInt(req.params.id);
    if (isNaN(tableId)) {
      return res.status(400).json({ error: 'Invalid table ID' });
    }

    const table = await prisma.table.findUnique({
      where: { id: tableId },
      include: {
        tablePlays: {
          where: { endTime: null }
        }
      }
    });

    if (!table) {
      return res.status(404).json({ error: 'Table not found' });
    }

    // Safety check: Cannot delete occupied or actively played table
    if (table.status === 'occupied' || (table.tablePlays && table.tablePlays.length > 0)) {
      const displayName = table.name || `${table.gameType} Table ${table.number}`;
      return res.status(400).json({
        error: `Cannot delete "${displayName}" because it is currently in use in an active visit! Please finish the game or switch tables before removing.`
      });
    }

    // Nullify tableId in historical completed tablePlays so past session records are preserved
    await prisma.tablePlay.updateMany({
      where: { tableId },
      data: { tableId: null }
    });

    // Remove any reservations for this table
    await prisma.tableBooking.deleteMany({
      where: { tableId }
    });

    // Delete table
    await prisma.table.delete({
      where: { id: tableId }
    });

    broadcast({ type: 'TABLE_DELETED', tableId });
    res.json({
      success: true,
      message: `Table "${table.name || `${table.gameType} Table ${table.number}`}" deleted successfully.`
    });
  } catch (error: any) {
    console.error('Error deleting table:', error);
    res.status(500).json({ error: error.message });
  }
});

// Create multiple tables (Bulk)
router.post('/bulk', authenticateToken, async (req, res) => {
  try {
    const { tables } = req.body;
    if (!tables || !Array.isArray(tables)) {
      return res.status(400).json({ error: 'An array of tables is required' });
    }

    const created = await prisma.table.createMany({
      data: tables.map((t: any) => ({
        number: parseInt(t.number),
        name: typeof t.name === 'string' && t.name.trim() ? t.name.trim() : null,
        gameType: t.gameType,
        status: 'available'
      })),
      skipDuplicates: true
    });

    broadcast({ type: 'TABLE_UPDATE' });
    res.status(201).json({ count: created.count });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;


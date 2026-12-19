import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

// Prioritize .env.local for local dev seeding
dotenv.config({ path: path.join(__dirname, '../.env.local'), override: true });
dotenv.config({ path: path.join(__dirname, '../.env') });

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

interface SeedSnapshot {
  exportedAt: string;
  tables: {
    number: number;
    name: string | null;
    gameType: string;
    ratePerHour: number | null;
    status: string;
  }[];
  menuItems: {
    name: string;
    price: number;
    category: string;
    isActive: boolean;
  }[];
}

async function main() {
  const dbUrl = process.env.DATABASE_URL || '';
  if (process.env.NODE_ENV === 'production') {
    throw new Error('REFUSED: seed.ts cannot run in production.');
  }
  const hostMatch = dbUrl.match(/@([^:/?#]+)/);
  const host = (hostMatch?.[1] || '').toLowerCase();
  if (host && host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error(`REFUSED: seed.ts only targets localhost/127.0.0.1 (got host "${host}").`);
  }

  console.log('Seeding database...');
  console.log('Target DB URL:', process.env.DATABASE_URL?.split('@')[1] || 'default');

  const snapshotPath = path.join(__dirname, 'seed-snapshot.json');
  const snapshot: SeedSnapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));

  // 1. Seed Staff (only admin + user)
  const adminPasswordHash = await bcrypt.hash('admin@123', 10);
  const userPasswordHash = await bcrypt.hash('user@123', 10);
  const staffMembers = [
    { username: 'admin', passwordHash: adminPasswordHash, name: 'Admin', role: 'owner' },
    { username: 'user', passwordHash: userPasswordHash, name: 'Staff', role: 'staff' }
  ];

  for (const staff of staffMembers) {
    await prisma.staff.upsert({
      where: { username: staff.username },
      update: {
        passwordHash: staff.passwordHash,
        name: staff.name,
        role: staff.role
      },
      create: staff
    });
  }
  console.log(`Staff seeded (${staffMembers.length} accounts: admin, user).`);

  // 2. Seed Floor Tables (exact names & custom rates)
  for (const t of snapshot.tables) {
    await prisma.table.upsert({
      where: {
        gameType_number: {
          gameType: t.gameType,
          number: t.number
        }
      },
      update: {
        name: t.name,
        ratePerHour: t.ratePerHour,
        status: 'available'
      },
      create: {
        number: t.number,
        name: t.name,
        gameType: t.gameType,
        ratePerHour: t.ratePerHour,
        status: 'available'
      }
    });
  }
  console.log(`Floor tables seeded (${snapshot.tables.length} stations).`);

  // 3. Seed Menu Items
  const menuMap = new Map<string, number>();
  for (const item of snapshot.menuItems) {
    const existing = await prisma.menuItem.findFirst({
      where: { name: item.name, category: item.category }
    });
    if (existing) {
      const updated = await prisma.menuItem.update({
        where: { id: existing.id },
        data: { price: item.price, isActive: item.isActive }
      });
      menuMap.set(`${item.category}::${item.name}`, updated.id);
    } else {
      const created = await prisma.menuItem.create({
        data: {
          name: item.name,
          price: item.price,
          category: item.category,
          isActive: item.isActive
        }
      });
      menuMap.set(`${item.category}::${item.name}`, created.id);
    }
  }
  console.log(`Menu items seeded (${snapshot.menuItems.length} items).`);

  console.log('Seeding complete successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

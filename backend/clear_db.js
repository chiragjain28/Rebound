const dotenv = require('dotenv');
const path = require('path');

// Safely load local development environment
dotenv.config({ path: path.join(__dirname, '.env.local'), override: true });
dotenv.config({ path: path.join(__dirname, '.env') });

// Strict safety guard to protect production database
const dbUrl = process.env.DATABASE_URL || '';
if (!dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1') && !dbUrl.includes('rebound_local')) {
  console.error('\nSAFETY CHECK FAILED: Attempted to run clear_db against non-local database!');
  console.error('Target URL:', dbUrl);
  console.error('Aborting immediately to protect production data.\n');
  process.exit(1);
}

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function clearData() {
  try {
    console.log('Clearing local transactional database:', dbUrl.split('@')[1] || dbUrl);

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE
          "InventoryTransaction",
          "Order",
          "TablePlay",
          "Payment",
          "CreditRecord",
          "TableBooking",
          "LegacySession",
          "Visit",
          "Customer",
          "CustomerFeedback"
        RESTART IDENTITY CASCADE
      `);
      await tx.table.updateMany({ data: { status: 'available' } });
    });

    console.log('Cleared transactional & customer tables; reset all floor tables to available.');
    console.log('Preserved: Staff logins, Tables, MenuItems, and InventoryItems.');
  } catch (error) {
    console.error('Error clearing data:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

clearData();

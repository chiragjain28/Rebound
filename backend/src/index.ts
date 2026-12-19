import express from 'express';
import cors from 'cors';
import http from 'http';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { initWebSocket } from './websocket';

// Route imports
import authRoutes from './routes/auth.routes';
import dashboardRoutes from './routes/dashboard.routes';
import visitRoutes from './routes/visit.routes';
import sessionRoutes from './routes/session.routes';
import menuRoutes from './routes/menu.routes';
import orderRoutes from './routes/order.routes';
import paymentRoutes from './routes/payment.routes';
import tableBookingRoutes from './routes/tableBooking.routes';
import creditRoutes from './routes/credit.routes';
import udharRoutes from './routes/udhar.routes';
import tableRoutes from './routes/table.routes';
import customerRoutes from './routes/customer.routes';
import reviewRoutes from './routes/review.routes';
import databaseRoutes from './routes/database.routes';
import employeeRoutes from './routes/employee.routes';
import expenseRoutes from './routes/expense.routes';
import cigaretteRoutes from './routes/cigarette.routes';
import { initNightlyAutoCloseJob } from './jobs/nightlyAutoClose';
import { reconcileAllCustomers } from './services/walletReconciliation.service';
import { ensureActiveTableUniqueIndex } from './utils/tableLock';

// Load .env.local first (dev overrides), then fallback to .env (prod defaults)
dotenv.config({ path: '.env.local', override: true });
if (process.env.DATABASE_URL?.includes('<your-dev-project>')) {
  delete process.env.DATABASE_URL;
}
if (process.env.DIRECT_URL?.includes('<your-dev-project>')) {
  delete process.env.DIRECT_URL;
}
dotenv.config();

const app = express();
const server = http.createServer(app);
const port = process.env.PORT || 3001;

const prismaClient = new PrismaClient();
export const prisma = prismaClient.$extends({
  query: {
    async $allOperations({ model, operation, args, query }) {
      const start = Date.now();
      const result = await query(args);
      const duration = Date.now() - start;
      console.log(`[PRISMA] ${model || 'Database'}.${operation} took ${duration}ms`);
      return result;
    },
  },
});

// CORS — allow frontend origins from env var (comma-separated) + production domain
const envOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = [
  'https://www.reboundclubs.tech',
  'https://reboundclubs.tech',
  'https://www.reboundclubs.in',
  'https://reboundclubs.in',
  'https://rebound-taupe-theta.vercel.app',
  ...envOrigins,
];

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin) {
      return callback(null, true);
    }
    // Allow any localhost port for local development
    if (/^http:\/\/localhost:\d+$/.test(origin)) {
      return callback(null, true);
    }
    // Allow known production origins
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true,
}));
app.use(express.json({ limit: '5mb' }));

// Routes setup
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/visits', visitRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/bookings', tableBookingRoutes);
app.use('/api/credits', creditRoutes);
app.use('/api/udhar', udharRoutes);
app.use('/api/tables', tableRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/database', databaseRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/cigarettes', cigaretteRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'healthy', time: new Date() });
});

// Initialize WebSocket server
initWebSocket(server);

server.listen(port, async () => {
  console.log(`Rebound ERP Backend listening on http://localhost:${port}`);
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log('[DB] Local PostgreSQL connected successfully.');
    initNightlyAutoCloseJob();
    await reconcileAllCustomers();
    await ensureActiveTableUniqueIndex(prisma);
  } catch (err) {
    console.warn('[DB] Warning: Cannot reach database server (' + (err.message || err) + ').');
    console.warn("[DB] Ensure local PostgreSQL is running (run 'npm run db:start').");
  }
});

// Graceful shutdown handling
const gracefulShutdown = async (signal: string) => {
  console.log(`\nReceived ${signal}. Starting graceful shutdown...`);
  try {
    // Stop accepting new connections
    server.close(() => {
      console.log('HTTP server closed.');
    });
    // Disconnect Prisma
    await prisma.$disconnect();
    console.log('Prisma disconnected successfully.');
    process.exit(0);
  } catch (error) {
    console.error('Error during shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGUSR2', () => gracefulShutdown('SIGUSR2')); // For nodemon restarts

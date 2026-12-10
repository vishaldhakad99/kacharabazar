import './config/env.js';
import express from 'express';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import { connectDB, disconnectDB, getLastDbError } from './config/db.js';
import { initSocket } from './services/socket.js';
import { startVehicleSimulator, stopVehicleSimulator } from './services/vehicleSimulator.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';
import { apiLimiter, authLimiter } from './middleware/rateLimiter.js';
import { sanitizeRequest } from './middleware/security.js';

// Route imports
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import wardRoutes from './routes/wardRoutes.js';
import pickupRoutes from './routes/pickupRoutes.js';
import dumpRoutes from './routes/dumpRoutes.js';
import vehicleRoutes from './routes/vehicleRoutes.js';
import routeRoutes from './routes/routeRoutes.js';
import rewardRoutes from './routes/rewardRoutes.js';
import redemptionRoutes from './routes/redemptionRoutes.js';
import pointRoutes from './routes/pointRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import announcementRoutes from './routes/announcementRoutes.js';
import issueRoutes from './routes/issueRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const isServerless = Boolean(process.env.VERCEL);

// Respect reverse-proxy headers (Vercel / Render / Nginx) for rate limiting and HTTPS cookies
app.set('trust proxy', 1);

// Disable fingerprinting header
app.disable('x-powered-by');

// Initialize Socket.io only in persistent server environments
if (!isServerless) {
  initSocket(server);
}

// Security and utility middleware
app.use(
  helmet({
    contentSecurityPolicy: false, // Allows OSM map tiles, ImageKit, and Unsplash images
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    frameguard: { action: 'sameorigin' },
  })
);

const configuredOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
  'https://kacharabazar.vercel.app',
  ...configuredOrigins,
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
]);

const isAllowedOrigin = (origin) => {
  if (!origin || allowedOrigins.has(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/kacharabazar(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin)) return true;
  return false;
};

app.use(
  cors({
    origin: function (origin, callback) {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      const corsErr = new Error('CORS policy: Origin not allowed');
      corsErr.statusCode = 403;
      return callback(corsErr, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(sanitizeRequest);

if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Serve uploaded static files safely (use writable /tmp on serverless read-only filesystem)
const uploadsDir = isServerless
  ? path.join(os.tmpdir(), 'kachra_bazar_uploads')
  : path.join(__dirname, '../uploads');
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch (dirErr) {
  console.warn('[Uploads] Could not initialize local uploads directory:', dirErr.message);
}
app.use('/uploads', express.static(uploadsDir));
app.use('/api/uploads', express.static(uploadsDir));

// Root API information endpoint (avoids 404 on direct backend access)
app.get('/', (req, res) => {
  const clientDistDir = path.join(__dirname, '../../client/dist');
  if (fs.existsSync(path.join(clientDistDir, 'index.html'))) {
    return res.sendFile(path.join(clientDistDir, 'index.html'));
  }
  res.status(200).json({
    success: true,
    message: 'Welcome to Kachra Bazar API - Municipal Waste Management Platform (Bhopal)',
    health: '/api/health',
    version: '1.0.0',
    status: 'online',
  });
});

// Health check & API root routes
const sendHealthPayload = (req, res) => {
  const readyStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  const uri = process.env.MONGODB_URI || '';
  const hasMongoUri = Boolean(uri && !uri.includes('<') && !uri.includes('>'));
  const dbError = getLastDbError();
  res.status(200).json({
    success: true,
    message: 'Kachra Bazar API is running smoothly',
    timestamp: new Date().toISOString(),
    service: 'Municipal Waste Management Engine - Bhopal',
    database: readyStates[mongoose.connection.readyState] || 'unknown',
    envConfigured: hasMongoUri,
    ...(dbError ? { dbError } : {}),
    environment: isServerless ? 'vercel-serverless' : process.env.NODE_ENV || 'development',
  });
};

app.get('/api', sendHealthPayload);
app.get('/api/health', sendHealthPayload);

// Ensure database connection on API requests (supports serverless cold starts)
app.use('/api', async (req, res, next) => {
  if (req.path === '/' || req.path === '/health') return next();
  try {
    await connectDB();
    next();
  } catch (err) {
    return res.status(503).json({
      success: false,
      message: err.message || 'Database connection unavailable.',
    });
  }
});

// Apply general API rate limiting
app.use('/api', apiLimiter);

// Mount API routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/wards', wardRoutes);
app.use('/api/pickups', pickupRoutes);
app.use('/api/dumps', dumpRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/routes', routeRoutes);
app.use('/api/rewards', rewardRoutes);
app.use('/api/redemptions', redemptionRoutes);
app.use('/api/points', pointRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/issues', issueRoutes);
app.use('/api/uploads', uploadRoutes);

// SPA fallback for frontend routes in local/standalone production builds (skip in serverless)
if (!isServerless) {
  const clientDistDir = path.join(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/uploads')) {
        return next();
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }
}

// Catch 404 & Central Error Handling
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

// Start server if running standalone (skip in Jest test & Vercel serverless)
if (process.env.NODE_ENV !== 'test' && !isServerless) {
  connectDB().then(() => {
    // Start background live vehicle simulator
    startVehicleSimulator();

    server.listen(PORT, () => {
      console.log(`=======================================================`);
      console.log(` 🚀 Kachra Bazar Backend Server running on port ${PORT}`);
      console.log(` 📍 Pilot City: Bhopal Municipal Corporation (BMC)`);
      console.log(` 🌿 Student Team: Sourabh Patel, Vishal Dhakad, Rehman Khan, Zeeshan Ashraf`);
      console.log(` 🎓 Institute: SIRTE, Sagar Group of Institutions, Bhopal`);
      console.log(`=======================================================`);
    });

    const shutdown = async (signal) => {
      console.log(`\n[Server] ${signal} received. Shutting down gracefully...`);
      stopVehicleSimulator();
      server.close(async () => {
        await disconnectDB();
        process.exit(0);
      });
    };

    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  }).catch((err) => {
    console.error('Fatal Database Connection Failure:', err);
  });
}

export { app, server };
export default app;

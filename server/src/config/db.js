import mongoose from 'mongoose';
import Ward from '../models/Ward.js';
import User from '../models/User.js';
import Reward from '../models/Reward.js';
import Vehicle from '../models/Vehicle.js';
import Route from '../models/Route.js';
import PickupRequest from '../models/PickupRequest.js';
import DumpReport from '../models/DumpReport.js';
import Announcement from '../models/Announcement.js';

let memoryServer = null;
let connectionPromise = null;
let defaultDataSeeded = false;
let lastDbError = null;

export const getLastDbError = () => lastDbError;

// Initial Bhopal wards, demo users, fleet, routes, and rewards seed helper if database is empty
const ensureDefaultData = async () => {
  try {
    let wards = await Ward.find().sort({ code: 1 });
    if (wards.length === 0) {
      console.log('[Database] No wards detected. Seeding 8 Bhopal Wards automatically...');
      const defaultWards = [
        { name: 'Ward 10 - MP Nagar Zone 1', code: 'W-010', city: 'Bhopal', population: 38500, center: { type: 'Point', coordinates: [77.4326, 23.2332] } },
        { name: 'Ward 24 - Arera Colony E-3', code: 'W-024', city: 'Bhopal', population: 42000, center: { type: 'Point', coordinates: [77.4285, 23.2185] } },
        { name: 'Ward 45 - Kolar Road Main', code: 'W-045', city: 'Bhopal', population: 55000, center: { type: 'Point', coordinates: [77.4195, 23.1895] } },
        { name: 'Ward 32 - TT Nagar New Market', code: 'W-032', city: 'Bhopal', population: 36000, center: { type: 'Point', coordinates: [77.3995, 23.2385] } },
        { name: 'Ward 15 - Shahpura Lake View', code: 'W-015', city: 'Bhopal', population: 31000, center: { type: 'Point', coordinates: [77.4265, 23.1995] } },
        { name: 'Ward 08 - Old City Chowk', code: 'W-008', city: 'Bhopal', population: 62000, center: { type: 'Point', coordinates: [77.4015, 23.2625] } },
        { name: 'Ward 52 - Hoshangabad Road', code: 'W-052', city: 'Bhopal', population: 48000, center: { type: 'Point', coordinates: [77.4585, 23.1855] } },
        { name: 'Ward 61 - Ayodhya Bypass', code: 'W-061', city: 'Bhopal', population: 44000, center: { type: 'Point', coordinates: [77.4695, 23.2725] } },
      ];
      wards = await Ward.insertMany(defaultWards);
      console.log('[Database] 8 Bhopal Wards seeded successfully.');
    }

    const firstWard = wards[0];
    const secondWard = wards[1] || firstWard;

    const userCount = await User.countDocuments();
    if (userCount === 0) {
      console.log('[Database] No users detected. Seeding core demo accounts (Admin, Worker, Citizen)...');
      const hash = await User.hashPassword('Demo@1234');
      await User.insertMany([
        {
          name: 'Dr. Rakesh Swaroop (BMC Sanitation Chief)',
          email: 'admin@kachrabazar.in',
          phone: '+91 98260 12345',
          passwordHash: hash,
          role: 'admin',
          ward: firstWard?._id,
          address: 'Bhopal Municipal Corporation HQ, Mata Mandir, Bhopal',
          isActive: true,
        },
        {
          name: 'Mukesh Kumar Dhakad',
          email: 'worker1@kachrabazar.in',
          phone: '+91 98261 00001',
          passwordHash: hash,
          role: 'worker',
          ward: firstWard?._id,
          address: 'Ward W-010 Sanitation Depot, Bhopal',
          isActive: true,
        },
        {
          name: 'Aarav Sharma',
          email: 'citizen@kachrabazar.in',
          phone: '+91 98765 43210',
          passwordHash: hash,
          role: 'citizen',
          ward: firstWard?._id,
          address: 'House #42, Sector A, MP Nagar, Bhopal',
          ecoBalance: 250,
          lifetimePoints: 500,
          streakCount: 5,
          isActive: true,
        },
      ]);
      console.log('[Database] Demo accounts created successfully.');
    }

    const [adminUser, workerUser, citizenUser] = await Promise.all([
      User.findOne({ role: 'admin' }),
      User.findOne({ role: 'worker' }),
      User.findOne({ role: 'citizen' }),
    ]);

    const rewardCount = await Reward.countDocuments();
    if (rewardCount === 0) {
      console.log('[Database] No rewards detected. Seeding initial rewards catalog...');
      await Reward.insertMany([
        {
          title: '₹100 Bhopal Metro Rail Smart Card Top-up',
          description: 'Recharge coupon for Bhopal Metro rapid transit travel card.',
          category: 'vouchers',
          pointsCost: 100,
          stock: 50,
          partnerName: 'MP Metro Rail Corporation Ltd. (MPMRCL)',
          terms: 'Valid on Orange & Blue line corridors across Bhopal.',
        },
        {
          title: '₹200 Electricity Bill Rebate (MPEZ)',
          description: 'Direct rebate on monthly domestic residential electricity consumption.',
          category: 'utilities',
          pointsCost: 200,
          stock: 40,
          partnerName: 'MP Madhya Kshetra Vidyut Vitaran Co. Ltd.',
          terms: 'Valid on residential domestic connections within Bhopal limits.',
        },
        {
          title: 'Home Composting Kit & Dual Dustbin Set',
          description: 'Color-coded wet/dry segregation bins with organic composting starter.',
          category: 'goods',
          pointsCost: 150,
          stock: 30,
          partnerName: 'Bhopal Municipal Green Initiative',
          terms: 'Redeemable at your ward sanitation office.',
        },
      ]);
      console.log('[Database] Initial rewards seeded successfully.');
    }

    if (firstWard && (await Vehicle.countDocuments()) === 0) {
      const vehicles = await Vehicle.insertMany([
        {
          regNumber: 'MP04-GB-1021',
          type: 'tipper_truck',
          ward: firstWard._id,
          driver: workerUser?._id || null,
          status: 'on_route',
          capacityKg: 1500,
          currentLocation: { type: 'Point', coordinates: firstWard.center.coordinates },
        },
        {
          regNumber: 'MP04-GB-2045',
          type: 'compactor',
          ward: secondWard._id,
          driver: workerUser?._id || null,
          status: 'idle',
          capacityKg: 3000,
          currentLocation: { type: 'Point', coordinates: secondWard.center.coordinates },
        },
      ]);

      if ((await Route.countDocuments()) === 0 && vehicles[0] && workerUser) {
        const [lng, lat] = firstWard.center.coordinates;
        await Route.create({
          name: `${firstWard.name} Morning Sweep`,
          ward: firstWard._id,
          vehicle: vehicles[0]._id,
          worker: workerUser._id,
          status: 'in_progress',
          startedAt: new Date(),
          stops: [
            { location: { type: 'Point', coordinates: [lng - 0.004, lat - 0.002] }, address: 'DB City Square Stop', order: 1, status: 'completed' },
            { location: { type: 'Point', coordinates: [lng, lat] }, address: 'MP Nagar Zone 1 Market', order: 2, status: 'pending' },
            { location: { type: 'Point', coordinates: [lng + 0.005, lat + 0.003] }, address: 'Chetak Bridge Junction', order: 3, status: 'pending' },
          ],
        });
      }
    }

    if (firstWard && citizenUser && (await PickupRequest.countDocuments()) === 0) {
      const [lng, lat] = firstWard.center.coordinates;
      await PickupRequest.insertMany([
        {
          citizen: citizenUser._id,
          ward: firstWard._id,
          wasteType: 'wet',
          address: citizenUser.address || 'Sector A, MP Nagar, Bhopal',
          location: { type: 'Point', coordinates: [lng + 0.001, lat + 0.001] },
          slot: '07:00 - 09:00',
          status: 'assigned',
          assignedWorker: workerUser?._id || null,
        },
        {
          citizen: citizenUser._id,
          ward: firstWard._id,
          wasteType: 'recyclable',
          address: citizenUser.address || 'Sector A, MP Nagar, Bhopal',
          location: { type: 'Point', coordinates: [lng - 0.001, lat + 0.002] },
          slot: '09:00 - 11:00',
          status: 'verified',
          segregation: 'correct',
          pointsAwarded: 20,
          assignedWorker: workerUser?._id || null,
          collectedAt: new Date(Date.now() - 86400000),
          verifiedAt: new Date(Date.now() - 82800000),
        },
      ]);
    }

    if (firstWard && citizenUser && (await DumpReport.countDocuments()) === 0) {
      const [lng, lat] = firstWard.center.coordinates;
      await DumpReport.create({
        reporter: citizenUser._id,
        ward: firstWard._id,
        location: { type: 'Point', coordinates: [lng + 0.003, lat - 0.002] },
        address: `Service Lane near ${firstWard.name}`,
        photoBefore: 'https://images.unsplash.com/photo-1611284446314-60a58ac0deb9?w=600&auto=format&fit=crop&q=80',
        description: 'Roadside plastic and packaging dump accumulating near corner lane.',
        severity: 'medium',
        status: 'open',
      });
    }

    if (adminUser && (await Announcement.countDocuments()) === 0) {
      await Announcement.create({
        title: 'Swachh Survekshan: Bhopal Source Segregation Drive',
        body: 'Separate wet organic kitchen waste and dry recyclables daily before 07:00 AM collection.',
        ward: null,
        createdBy: adminUser._id,
        priority: 'normal',
      });
    }
  } catch (err) {
    console.warn('[Database] Initial data seed check skipped:', err.message);
  }
};

export const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = (async () => {
    let primaryUri = process.env.MONGODB_URI;

    // Never allow test runs to mutate a remote MongoDB Atlas cluster
    if (process.env.NODE_ENV === 'test' && primaryUri && primaryUri.startsWith('mongodb+srv://')) {
      primaryUri = '';
    }

    // Safeguard: Check if primaryUri has unfilled placeholders like <db_username> or <...>
    const hasPlaceholders = primaryUri && (primaryUri.includes('<') || primaryUri.includes('>'));
    if (hasPlaceholders) {
      console.warn(`[Database] MONGODB_URI contains unreplaced placeholder brackets (<...>). Falling back to local MongoDB.`);
      primaryUri = '';
    }

    const isServerless = Boolean(process.env.VERCEL);
    const fallbackLocalUri = 'mongodb://127.0.0.1:27017/kachra_bazar';
    const targetUri = primaryUri || (isServerless ? '' : fallbackLocalUri);
    const isRemoteUri = Boolean(targetUri) && (targetUri.startsWith('mongodb+srv://') || !targetUri.includes('127.0.0.1'));

    if (targetUri) {
      try {
        const conn = await mongoose.connect(targetUri, {
          serverSelectionTimeoutMS: isServerless || isRemoteUri ? 6000 : 2000,
        });
        lastDbError = null;
        console.log(`[Database] MongoDB connected successfully: ${conn.connection.host}/${conn.connection.name}`);
        if (!defaultDataSeeded) {
          await ensureDefaultData();
          defaultDataSeeded = true;
        }
        return conn;
      } catch (err) {
        lastDbError = err.message;
        console.warn(`[Database] Connection to primary MongoDB failed: ${err.message}`);
        if (isServerless) {
          throw new Error(`MongoDB Atlas connection failed (${err.message}). Check Atlas Network Access (0.0.0.0/0) and credentials.`);
        }
      }
    } else if (isServerless) {
      lastDbError = hasPlaceholders
        ? 'MONGODB_URI contains unreplaced <...> placeholders'
        : 'MONGODB_URI environment variable is not set on this Vercel project';
      throw new Error(`Database connection unavailable: ${lastDbError}.`);
    }

    // If not in serverless and targetUri wasn't already local, try local MongoDB
    if (!isServerless && targetUri !== fallbackLocalUri) {
      try {
        console.log(`[Database] Attempting fallback to local MongoDB (${fallbackLocalUri})...`);
        const localConn = await mongoose.connect(fallbackLocalUri, {
          serverSelectionTimeoutMS: 2000,
        });
        lastDbError = null;
        console.log(`[Database] Local MongoDB connected successfully: ${localConn.connection.host}/${localConn.connection.name}`);
        if (!defaultDataSeeded) {
          await ensureDefaultData();
          defaultDataSeeded = true;
        }
        return localConn;
      } catch (localErr) {
        console.warn(`[Database] Local MongoDB unavailable (${localErr.message}).`);
      }
    }

    // Embedded MongoDB fallback (available when mongodb-memory-server is installed in dev/test)
    console.log('[Database] Initializing automated embedded MongoDB instance...');
    try {
      // Indirect import specifier keeps serverless bundlers from tracing dev-only binaries
      const memoryPkg = 'mongodb-memory-server';
      const { MongoMemoryServer } = await import(memoryPkg);
      memoryServer = await MongoMemoryServer.create({
        instance: {
          dbName: 'kachra_bazar',
        },
      });
      const memoryUri = memoryServer.getUri();
      const conn = await mongoose.connect(memoryUri);
      lastDbError = null;
      console.log(`[Database] Embedded MongoDB initialized & connected at: ${memoryUri}`);
      if (!defaultDataSeeded) {
        await ensureDefaultData();
        defaultDataSeeded = true;
      }
      return conn;
    } catch (fallbackErr) {
      connectionPromise = null;
      lastDbError = fallbackErr.message;
      console.error('[Database] Failed to connect to MongoDB:', fallbackErr.message);
      throw new Error('Database connection unavailable. Please configure MONGODB_URI.');
    }
  })();

  try {
    return await connectionPromise;
  } catch (err) {
    connectionPromise = null;
    throw err;
  }
};

export const disconnectDB = async () => {
  connectionPromise = null;
  defaultDataSeeded = false;
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
};

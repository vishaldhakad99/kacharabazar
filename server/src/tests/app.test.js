import request from 'supertest';
import { app } from '../server.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { User, PickupRequest, EcoPointTransaction, Ward } from '../models/index.js';

describe('Kachra Bazar Full Stack API Tests', () => {
  let adminToken = '';
  let workerToken = '';
  let citizenToken = '';
  let citizenId = '';
  let sampleWardId = '';
  let samplePickupId = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await connectDB();

    // Fetch sample ward
    const ward = await Ward.findOne();
    if (ward) sampleWardId = ward._id.toString();

    // 1. Login Admin
    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@kachrabazar.in', password: 'Demo@1234' });
    adminToken = adminRes.body.token;

    // 2. Login Worker
    const workerRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'worker1@kachrabazar.in', password: 'Demo@1234' });
    workerToken = workerRes.body.token;

    // 3. Login Citizen
    const citizenRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'citizen@kachrabazar.in', password: 'Demo@1234' });
    citizenToken = citizenRes.body.token;
    citizenId = citizenRes.body.user._id;
  });

  afterAll(async () => {
    await disconnectDB();
  });

  describe('1. Health Check & Public Endpoints', () => {
    it('GET /api/health should return 200 OK with service info', async () => {
      const res = await request(app).get('/api/health');
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.service).toContain('Bhopal');
      expect(res.headers).not.toHaveProperty('x-powered-by');
      expect(res.headers).toHaveProperty('x-content-type-options', 'nosniff');
    });

    it('GET /api/wards should return Bhopal wards list without auth', async () => {
      const res = await request(app).get('/api/wards');
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.wards)).toBe(true);
      expect(res.body.wards.length).toBeGreaterThan(0);
    });

    it('GET /api/dumps/public should return public anonymized hotspots', async () => {
      const res = await request(app).get('/api/dumps/public');
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.dumps)).toBe(true);
    });
  });

  describe('2. Authentication & RBAC', () => {
    it('POST /api/auth/register should create a new citizen account', async () => {
      const uniqueEmail = `testcitizen_${Date.now()}@example.com`;
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Pooja Sharma',
          email: uniqueEmail,
          phone: '+91 98930 11223',
          password: 'Demo@1234',
          ward: sampleWardId,
          address: 'Flat 102, Green Meadows, Arera Colony, Bhopal',
        });

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.user.role).toBe('citizen');
      expect(res.body.user).not.toHaveProperty('passwordHash');
    });

    it('POST /api/auth/register should reject invalid email format with 400', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Invalid User',
          email: 'not-an-email',
          phone: '+91 98930 00000',
          password: 'Password123',
          ward: sampleWardId,
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body).toHaveProperty('errors');
      expect(res.body.message).toContain('valid email');
    });

    it('POST /api/auth/register should reject short password with 400', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Short Pass',
          email: 'shortpass@example.com',
          phone: '+91 98930 00000',
          password: '123',
          ward: sampleWardId,
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('at least 6 characters');
    });

    it('POST /api/auth/login should reject invalid email structure with 400', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'bad-email-format',
          password: 'somepassword',
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('valid email');
    });

    it('GET /api/auth/me must not expose passwordHash on authenticated user', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.user).not.toHaveProperty('passwordHash');
    });

    it('Citizen should be FORBIDDEN (403) from accessing Admin Analytics', async () => {
      const res = await request(app)
        .get('/api/analytics/overview')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.statusCode).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('Admin should be AUTHORIZED (200) to access Analytics Overview', async () => {
      const res = await request(app)
        .get('/api/analytics/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.kpis).toHaveProperty('completionRate');
    });
  });

  describe('3. Pickup Creation & Worker Segregation Verification Flow', () => {
    it('Citizen can create a waste pickup request with coordinates', async () => {
      const res = await request(app)
        .post('/api/pickups')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          wasteType: 'wet',
          address: 'E-3/45, Arera Colony, Bhopal',
          location: { coordinates: [77.4326, 23.2131] },
          slot: '07:00 - 09:00',
        });

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.pickup.status).toBe('pending');
      samplePickupId = res.body.pickup._id;
    });

    it('Worker verifies pickup segregation as "correct" and credits +20 points', async () => {
      // First get citizen balance before verification
      const userBefore = await User.findById(citizenId);
      const balanceBefore = userBefore.ecoBalance;

      const res = await request(app)
        .post(`/api/pickups/${samplePickupId}/verify`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({
          segregation: 'correct',
          workerNotes: 'All organic waste properly separated in green bin.',
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.pointsAwarded).toBe(20);
      expect(res.body.pickup.status).toBe('verified');
      expect(res.body.pickup.segregation).toBe('correct');

      // Verify user's balance increased by exactly +20
      const userAfter = await User.findById(citizenId);
      expect(userAfter.ecoBalance).toBe(balanceBefore + 20);
    });

    it('Double verification on the same pickup must be REJECTED (400)', async () => {
      const res = await request(app)
        .post(`/api/pickups/${samplePickupId}/verify`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({
          segregation: 'correct',
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('already been verified');
    });

    it('POST /api/pickups should reject invalid waste category with 400', async () => {
      const res = await request(app)
        .post('/api/pickups')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          wasteType: 'radioactive',
          address: 'Test Address',
          location: { coordinates: [77.4, 23.2] },
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Invalid waste category');
    });

    it('POST /api/pickups should reject missing location coordinates with 400', async () => {
      const res = await request(app)
        .post('/api/pickups')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          wasteType: 'dry',
          address: 'Test Address',
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Coordinates must be an array');
    });

    it('POST /api/dumps should reject invalid dump report payload with 400', async () => {
      const res = await request(app)
        .post('/api/dumps')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          description: '',
          location: { coordinates: [77.4] },
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('4. Eco-Points Summary & Rewards Bazar Redemption', () => {
    it('Citizen gets "Your Worth" summary with tier, kg segregated, CO2 saved', async () => {
      const res = await request(app)
        .get('/api/points/summary')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.summary).toHaveProperty('ecoBalance');
      expect(res.body.summary).toHaveProperty('currentTier');
      expect(res.body.summary).toHaveProperty('kgSegregated');
      expect(res.body.summary).toHaveProperty('co2SavedKg');
    });

    it('Citizen can redeem a reward when points balance is sufficient', async () => {
      // Set citizen balance to 300 to guarantee sufficient funds
      await User.findByIdAndUpdate(citizenId, { ecoBalance: 300 });

      // Find an active reward (e.g. ₹150 water rebate or ₹200 electricity)
      const catalogRes = await request(app).get('/api/rewards');
      const reward = catalogRes.body.rewards[0];

      const res = await request(app)
        .post(`/api/rewards/${reward._id}/redeem`)
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.redemption).toHaveProperty('code');
      expect(res.body.redemption.code).toMatch(/^KB-/);
    });

    it('GET /api/redemptions/me returns citizen redemptions and rejects invalid admin status', async () => {
      const meRes = await request(app)
        .get('/api/redemptions/me')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(meRes.statusCode).toBe(200);
      expect(meRes.body.success).toBe(true);
      expect(meRes.body.redemptions.length).toBeGreaterThan(0);

      const redemptionId = meRes.body.redemptions[0]._id;
      const badStatusRes = await request(app)
        .patch(`/api/redemptions/${redemptionId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'bogus_status' });

      expect(badStatusRes.statusCode).toBe(400);
    });
  });

  describe('5. Registration Ward Population, Dumps Clearance & Fleet Validation', () => {
    it('POST /api/auth/register returns populated ward and preserves dotted Gmail addresses', async () => {
      const dottedEmail = `citizen.dot.${Date.now()}@gmail.com`;
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Dotted Email Citizen',
          email: dottedEmail,
          phone: '+91 98260 55443',
          password: 'Password123',
          ward: sampleWardId,
        });

      expect(regRes.statusCode).toBe(201);
      expect(regRes.body.user.email).toBe(dottedEmail.toLowerCase());
      expect(regRes.body.user.ward).toHaveProperty('name');

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: dottedEmail, password: 'Password123' });

      expect(loginRes.statusCode).toBe(200);
      expect(loginRes.body.success).toBe(true);
    });

    it('PATCH /api/auth/profile rejects invalid ward ObjectId with 400 and updates valid profile', async () => {
      const badRes = await request(app)
        .patch('/api/auth/profile')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ ward: 'not-an-object-id' });

      expect(badRes.statusCode).toBe(400);

      const goodRes = await request(app)
        .patch('/api/auth/profile')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ address: 'Updated Address, Bhopal' });

      expect(goodRes.statusCode).toBe(200);
      expect(goodRes.body.user.address).toBe('Updated Address, Bhopal');
    });

    it('Citizen dump report -> Worker clearance credits +30 bonus eco-points', async () => {
      const userBefore = await User.findById(citizenId);
      const balanceBefore = userBefore.ecoBalance;

      const reportRes = await request(app)
        .post('/api/dumps')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({
          location: { coordinates: [77.4326, 23.2332] },
          address: 'Behind Zone 1 Market, Bhopal',
          photoBefore: '/uploads/sample-before.jpg',
          description: 'Plastic waste pile near storm drain',
          severity: 'high',
          ward: sampleWardId,
        });

      expect(reportRes.statusCode).toBe(201);
      const dumpId = reportRes.body.dump._id;

      const clearRes = await request(app)
        .patch(`/api/dumps/${dumpId}/clear`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({
          photoAfter: '/uploads/sample-after.jpg',
          workerNotes: 'Area cleared and disinfected',
        });

      expect(clearRes.statusCode).toBe(200);
      expect(clearRes.body.dump.status).toBe('cleared');

      const userAfter = await User.findById(citizenId);
      expect(userAfter.ecoBalance).toBe(balanceBefore + 30);
    });

    it('GET /api/vehicles and /api/routes return seeded fleet and validate route status updates', async () => {
      const vehiclesRes = await request(app)
        .get('/api/vehicles')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(vehiclesRes.statusCode).toBe(200);
      expect(vehiclesRes.body.vehicles.length).toBeGreaterThan(0);

      const routesRes = await request(app)
        .get('/api/routes')
        .set('Authorization', `Bearer ${workerToken}`);

      expect(routesRes.statusCode).toBe(200);
      expect(routesRes.body.routes.length).toBeGreaterThan(0);

      const routeId = routesRes.body.routes[0]._id;
      const badStatusRes = await request(app)
        .patch(`/api/routes/${routeId}`)
        .set('Authorization', `Bearer ${workerToken}`)
        .send({ status: 'invalid_state' });

      expect(badStatusRes.statusCode).toBe(400);
    });
  });

  describe('6. Security Hardening (NoSQL Sanitization, CORS & Regex Safety)', () => {
    it('Blocks unauthorized cross-origin requests with 403 CORS error', async () => {
      const res = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil-attacker.example.com');

      expect(res.statusCode).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('Allows Vercel deployment origin via CORS', async () => {
      const res = await request(app)
        .get('/api/health')
        .set('Origin', 'https://kacharabazar.vercel.app');

      expect(res.statusCode).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('https://kacharabazar.vercel.app');
    });

    it('Strips NoSQL operator keys ($) and safely escapes regex search characters', async () => {
      const nosqlRes = await request(app)
        .post('/api/auth/login')
        .send({ email: { $ne: null }, password: { $gt: '' } });

      expect(nosqlRes.statusCode).toBe(400);

      const searchRes = await request(app)
        .get('/api/pickups?search=([a-z]+)+')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(searchRes.statusCode).toBe(200);
      expect(searchRes.body.success).toBe(true);
    });

    it('Returns structured JSON 200 on /api and JSON 404 on unknown endpoints', async () => {
      const apiRootRes = await request(app).get('/api');
      expect(apiRootRes.statusCode).toBe(200);
      expect(apiRootRes.body.success).toBe(true);

      const unknownRes = await request(app).get('/api/nonexistent-endpoint-check');
      expect(unknownRes.statusCode).toBe(404);
      expect(unknownRes.body.success).toBe(false);
      expect(unknownRes.body.message).toContain('API endpoint not found');
    });

    it('Resolves /api/rewards/my-redemptions before /:id routes', async () => {
      const res = await request(app)
        .get('/api/rewards/my-redemptions')
        .set('Authorization', `Bearer ${citizenToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.redemptions)).toBe(true);
    });
  });
});

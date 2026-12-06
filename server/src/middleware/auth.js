import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';

const DEV_FALLBACK_SECRET = 'kachra_bazar_super_secure_jwt_secret_sirte_2026';

const getJwtSecret = () => {
  if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
    console.warn('[Security Warning] JWT_SECRET environment variable is not set in production.');
  }
  return process.env.JWT_SECRET || DEV_FALLBACK_SECRET;
};

export const protect = async (req, res, next) => {
  try {
    let token = null;

    // 1. Extract token from httpOnly cookie or Authorization header
    if (req.cookies && req.cookies.token && req.cookies.token !== 'none') {
      token = req.cookies.token;
    } else if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token || token === 'none') {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please log in to access this resource.',
      });
    }

    // 2. Verify token
    const decoded = jwt.verify(token, getJwtSecret());

    // 3. Find user and check if active (passwordHash omitted by default)
    const user = await User.findById(decoded.id);
    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'The user belonging to this token no longer exists or is disabled.',
      });
    }

    // Attach user to request (omit passwordHash for security)
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication token. Please log in again.',
    });
  }
};

// Role-based access control middleware
export const restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: Access restricted to roles [${roles.join(', ')}]. Your role is '${req.user?.role}'.`,
      });
    }
    next();
  };
};

export const getCookieOptions = (req) => {
  const isHttps = Boolean(
    req?.secure ||
      req?.headers?.['x-forwarded-proto'] === 'https' ||
      process.env.VERCEL === '1'
  );
  return {
    expires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
  };
};

// Generate JWT token and set httpOnly cookie
export const sendTokenResponse = (user, statusCode, res) => {
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';

  const token = jwt.sign({ id: user._id, role: user.role }, getJwtSecret(), {
    expiresIn,
  });

  res.cookie('token', token, getCookieOptions(res.req));

  const userObj = user.toObject ? user.toObject() : { ...user };
  delete userObj.passwordHash;
  delete userObj.__v;

  res.status(statusCode).json({
    success: true,
    token,
    user: userObj,
  });
};

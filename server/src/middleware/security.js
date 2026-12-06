/**
 * Security utilities for sanitizing untrusted input against NoSQL operator
 * injection ($gt, $ne, $where), prototype pollution, and ReDoS attacks.
 */

const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

const sanitizeValue = (value, depth = 0) => {
  if (depth > 12 || value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }

  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (BLOCKED_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = sanitizeValue(val, depth + 1);
    }
    return clean;
  }

  return value;
};

/**
 * Middleware that strips MongoDB operators ($) and prototype-pollution keys
 * from req.body, req.query, and req.params before handlers run.
 */
export const sanitizeRequest = (req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params);
  }
  next();
};

/**
 * Escapes special RegExp metacharacters to prevent regex syntax crashes and ReDoS.
 */
export const escapeRegex = (str = '') => {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

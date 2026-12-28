import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const STUDENT_ROLES = new Set(['student', 'candidate', 'participant']);

export const resolveAccessTtlForUser = (payload) => {
  const role = String(payload?.role || '').toLowerCase();
  if (!payload?.isSuperAdmin && STUDENT_ROLES.has(role)) {
    return env.STUDENT_ACCESS_TTL || '6h';
  }
  return env.ACCESS_TTL;
};

export const signAccessToken = (payload) => {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: resolveAccessTtlForUser(payload) });
};

export const signRefreshToken = (payload) => {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, { expiresIn: env.REFRESH_TTL });
};

export const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET);
  } catch (error) {
    return null;
  }
};

export const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, env.JWT_REFRESH_SECRET);
  } catch (error) {
    return null;
  }
};

export const getCookieOptions = (isRefresh = false) => {
  const isProd = env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: isRefresh ? 7 * 24 * 60 * 60 * 1000 : 15 * 60 * 1000,
    path: '/',
  };
};

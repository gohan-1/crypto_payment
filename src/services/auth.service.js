'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const prisma = require('../config/database');
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');

const SALT_ROUNDS = 12;
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '30d';
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────────
//  register
// ─────────────────────────────────────────────────────────────────────────────
async function register({ email, password, name }) {
  if (!email || !password) {
    throw new ApiError(400, 'email and password are required', true, '', 'auth-service', 'VALIDATION_ERROR');
  }

  if (password.length < 8) {
    throw new ApiError(400, 'Password must be at least 8 characters', true, '', 'auth-service', 'WEAK_PASSWORD');
  }

  const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists', true, '', 'auth-service', 'EMAIL_TAKEN');
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      email: email.toLowerCase(),
      passwordHash,
      name: name ?? null,
      isActive: true,
    },
    select: { id: true, email: true, name: true, createdAt: true },
  });

  logger.info(`[auth-service] New user registered: ${user.email}`);

  const { accessToken, refreshToken } = await _issueTokenPair(user.id);

  return { user, accessToken, refreshToken };
}

// ─────────────────────────────────────────────────────────────────────────────
//  login
// ─────────────────────────────────────────────────────────────────────────────
async function login({ email, password }) {
  if (!email || !password) {
    throw new ApiError(400, 'email and password are required', true, '', 'auth-service', 'VALIDATION_ERROR');
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  // Constant-time comparison even on not-found to prevent user enumeration
  const dummyHash = '$2a$12$dummyhashfortimingprotectiononly......................';
  const hashToCheck = user?.passwordHash ?? dummyHash;
  const match = await bcrypt.compare(password, hashToCheck);

  if (!user || !match) {
    throw new ApiError(401, 'Invalid email or password', true, '', 'auth-service', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new ApiError(401, 'Account is deactivated. Contact support.', true, '', 'auth-service', 'ACCOUNT_DEACTIVATED');
  }

  logger.info(`[auth-service] User logged in: ${user.email}`);

  const { accessToken, refreshToken } = await _issueTokenPair(user.id);

  return {
    user: { id: user.id, email: user.email, name: user.name },
    accessToken,
    refreshToken,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  refreshAccessToken  — accepts a valid refresh token, issues new pair
// ─────────────────────────────────────────────────────────────────────────────
async function refreshAccessToken(rawRefreshToken) {
  if (!rawRefreshToken) {
    throw new ApiError(400, 'Refresh token required', true, '', 'auth-service', 'MISSING_TOKEN');
  }

  const tokenHash = _hashToken(rawRefreshToken);

  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });

  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    throw new ApiError(401, 'Refresh token is invalid or expired', true, '', 'auth-service', 'INVALID_REFRESH_TOKEN');
  }

  // Revoke old token (rotation — one-time use)
  await prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date() },
  });

  const user = await prisma.user.findUnique({
    where: { id: stored.userId },
    select: { id: true, email: true, name: true, isActive: true },
  });

  if (!user || !user.isActive) {
    throw new ApiError(401, 'User not found or deactivated', true, '', 'auth-service', 'USER_NOT_FOUND');
  }

  const { accessToken, refreshToken } = await _issueTokenPair(user.id);

  return { user: { id: user.id, email: user.email, name: user.name }, accessToken, refreshToken };
}

// ─────────────────────────────────────────────────────────────────────────────
//  logout  — revokes a specific refresh token
// ─────────────────────────────────────────────────────────────────────────────
async function logout(rawRefreshToken) {
  if (!rawRefreshToken) return;

  const tokenHash = _hashToken(rawRefreshToken);

  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  }).catch(() => {});
}

// ─────────────────────────────────────────────────────────────────────────────
//  changePassword
// ─────────────────────────────────────────────────────────────────────────────
async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError(404, 'User not found', true, '', 'auth-service', 'NOT_FOUND');

  const match = await bcrypt.compare(currentPassword, user.passwordHash ?? '');
  if (!match) {
    throw new ApiError(401, 'Current password is incorrect', true, '', 'auth-service', 'WRONG_PASSWORD');
  }

  if (newPassword.length < 8) {
    throw new ApiError(400, 'New password must be at least 8 characters', true, '', 'auth-service', 'WEAK_PASSWORD');
  }

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });

  // Revoke all existing refresh tokens (force re-login everywhere)
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  logger.info(`[auth-service] Password changed for user ${userId}`);
}

// ─────────────────────────────────────────────────────────────────────────────
//  getProfile
// ─────────────────────────────────────────────────────────────────────────────
async function getProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, isActive: true, createdAt: true },
  });
  if (!user) throw new ApiError(404, 'User not found', true, '', 'auth-service', 'NOT_FOUND');
  return user;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Internal helpers
// ─────────────────────────────────────────────────────────────────────────────
async function _issueTokenPair(userId) {
  const accessToken = jwt.sign({ sub: userId }, config.jwt.secret, {
    expiresIn: ACCESS_TOKEN_TTL,
    issuer: 'payment-gateway',
  });

  const rawRefreshToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = _hashToken(rawRefreshToken);

  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });

  return { accessToken, refreshToken: rawRefreshToken };
}

function _hashToken(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

module.exports = { register, login, refreshAccessToken, logout, changePassword, getProfile };
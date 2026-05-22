'use strict';

const express = require('express');
const router = express.Router();
const authController = require('../controllers/user.controller');
const authenticate = require('../middlewares/auth');
const { authLimiter } = require('../middlewares/rateLimiter');


/**
 * @swagger
 * tags:
 *   - name: Auth
 *     description: User registration, login, and token management
 */

/**
 * @swagger
 * /api/user/register:
 *   post:
 *     summary: Register a new merchant/user account
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:    { type: string, example: "test@example.com" }
 *               password: { type: string, example: "s3cur3P@ssword" }
 *               name:     { type: string, example: "John Doe" }
 *     responses:
 *       "201": { description: Account created, returns accessToken }
 *       "409": { description: Email already in use }
 */
router.post('/register', authLimiter, authController.register);

/**
 * @swagger
 * /api/user/login:
 *   post:
 *     summary: Login with email and password
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:    { type: string }
 *               password: { type: string }
 *     responses:
 *       "200": { description: Returns accessToken + sets refreshToken cookie }
 *       "401": { description: Invalid credentials }
 */
router.post('/login', authLimiter, authController.login);

/**
 * @swagger
 * /api/user/refresh:
 *   post:
 *     summary: Issue a new access token using a refresh token
 *     tags: [Auth]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               refreshToken: { type: string, description: "Only needed if not using cookie" }
 *     responses:
 *       "200": { description: New accessToken issued }
 *       "401": { description: Invalid or expired refresh token }
 */
router.post('/refresh', authController.refresh);

/**
 * @swagger
 * /api/user/logout:
 *   post:
 *     summary: Revoke the current refresh token
 *     tags: [Auth]
 *     responses:
 *       "200": { description: Logged out }
 */
router.post('/logout', authController.logout);

/**
 * @swagger
 * /api/user/me:
 *   get:
 *     summary: Get the authenticated user's profile
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       "200": { description: User profile }
 */
router.get('/me', authenticate, authController.me);

/**
 * @swagger
 * /api/user/password:
 *   put:
 *     summary: Change password (requires current password)
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, newPassword]
 *             properties:
 *               currentPassword: { type: string }
 *               newPassword:     { type: string }
 *     responses:
 *       "200": { description: Password changed }
 *       "401": { description: Current password incorrect }
 */
router.put('/password', authenticate, authController.changePassword);

module.exports = router;
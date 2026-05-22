'use strict';

const authService = require('../services/auth.service');
const ApiError = require('../utils/ApiError');




// ─── Helpers ─────────────────────────────────────────────────────────────────
function _setRefreshCookie(res, token) {
  res.cookie('refreshToken', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    path: '/api/auth',
  });
}


// POST /api/auth/register
exports.register = async (req, res, next) => {
  try {
    const { email, password, name } = req.body;
    const result = await authService.register({ email, password, name });

    // Set refresh token as HttpOnly cookie
    _setRefreshCookie(res, result.refreshToken);

    return res.status(201).json({
      success: true,
      data: {
        user: result.user,
        accessToken: result.accessToken,
      },
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/auth/login
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const result = await authService.login({ email, password });

    _setRefreshCookie(res, result.refreshToken);

    return res.status(200).json({
      success: true,
      data: {
        user: result.user,
        accessToken: result.accessToken,
      },
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/auth/refresh
exports.refresh = async (req, res, next) => {
  try {
    // Accept from cookie (browser clients) or body (mobile/server clients)
    const rawToken = req.cookies?.refreshToken ?? req.body?.refreshToken;

    if (!rawToken) {
      throw new ApiError(400, 'Refresh token required', true, '', 'auth-controller', 'MISSING_TOKEN');
    }

    const result = await authService.refreshAccessToken(rawToken);

    _setRefreshCookie(res, result.refreshToken);

    return res.status(200).json({
      success: true,
      data: {
        user: result.user,
        accessToken: result.accessToken,
      },
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/auth/logout
exports.logout = async (req, res, next) => {
  try {
    const rawToken = req.cookies?.refreshToken ?? req.body?.refreshToken;
    await authService.logout(rawToken);

    res.clearCookie('refreshToken');

    return res.status(200).json({ success: true, message: 'Logged out' });
  } catch (err) {
    next(err);
  }
};

// GET /api/auth/me
exports.me = async (req, res, next) => {
  try {
    const user = await authService.getProfile(req.user.id);
    return res.status(200).json({ success: true, data: { user } });
  } catch (err) {
    next(err);
  }
};

// PUT /api/auth/password
exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      throw new ApiError(400, 'currentPassword and newPassword are required', true, '', 'auth-controller', 'VALIDATION_ERROR');
    }

    await authService.changePassword(req.user.id, { currentPassword, newPassword });

    res.clearCookie('refreshToken');

    return res.status(200).json({ success: true, message: 'Password updated. Please log in again.' });
  } catch (err) {
    next(err);
  }
};

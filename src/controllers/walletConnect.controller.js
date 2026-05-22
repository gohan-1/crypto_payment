'use strict';

const ApiError = require('../utils/ApiError');

exports.storeSession = async (req, res, next) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            throw new ApiError(401, 'Unauthorized access context', true, '', 'controller:walletconnect', 'AUTHENTICATION_REQUIRED');
        }

        const session = req.body; // WalletConnect session JSON

        // Persist session for authenticated userId
        return res.status(201).json({
            success: true,
            data: {
                userId,
                stored: true,
                session
            }
        });
    } catch (err) {
        next(err);
    }
};

exports.deleteSession = async (req, res, next) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            throw new ApiError(401, 'Unauthorized access context', true, '', 'controller:walletconnect', 'AUTHENTICATION_REQUIRED');
        }

        // Delete session logic for authenticated userId
        return res.status(200).json({
            success: true,
            message: 'WalletConnect session cleared successfully'
        });
    } catch (err) {
        next(err);
    }
};

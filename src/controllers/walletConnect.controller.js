'use strict';

exports.storeSession = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const session = req.body; // WalletConnect session JSON

    // Persist session for userId
    return res.status(201).json({ userId, stored: true });
  } catch (err) {
    next(err);
  }
};

exports.deleteSession = async (req, res, next) => {
  try {
    const userId = req.user.id;
    // Delete session for userId
    return res.status(204).send();
  } catch (err) {
    next(err);
  }
};

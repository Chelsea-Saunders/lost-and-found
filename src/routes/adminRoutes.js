const express = require('express');
const router = express.Router();

const { ensureAuth, ensureAdmin } = require('../middleware/auth');
const userController = require('../controllers/userControllers');

router.get(
    '/users',
    ensureAuth,
    ensureAdmin,
    userController.getAllUsers);

router.get(
    '/users/:id',
    ensureAuth,
    ensureAdmin,
    userController.getUserById);

router.patch(
    '/users/:id/role',
    ensureAuth,
    ensureAdmin,
    userController.updateUserRole);

module.exports = router;
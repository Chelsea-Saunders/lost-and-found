const express = require("express");
const router = express.Router();
const { validateObjectId } = require("../middleware/validateObjectId");

const { ensureAuth, ensureAdmin } = require("../middleware/auth");
const adminController = require("../controllers/adminControllers");

router.get("/users", ensureAuth, ensureAdmin, adminController.getAllUsers);

router.get(
  "/users/:id",
  ensureAuth,
  validateObjectId(),
  ensureAdmin,
  adminController.getUserById,
);

router.patch(
  "/users/:id/role",
  ensureAuth,
  ensureAdmin,
  validateObjectId(),
  adminController.updateUserRole,
);

module.exports = router;

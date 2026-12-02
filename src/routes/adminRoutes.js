const express = require("express");
const router = express.Router();
const { validateObjectId } = require("../middleware/validateObjectId");
const { ensureAuth, ensureAdmin } = require("../middleware/auth");
const userController = require("../controllers/userControllers");

router.get("/users", ensureAuth, ensureAdmin, userController.getAllUsers);

router.get(
  "/users/:id",
  ensureAuth,
  ensureAdmin,
  validateObjectId(),
  userController.getUserById,
);

router.patch(
  "/users/:id/role",
  ensureAuth,
  ensureAdmin,
  validateObjectId(),
  userController.updateUserRole,
);

module.exports = router;

const express = require("express");
const router = express.Router({ mergeParams: true });
const { validateObjectId } = require("../middleware/validateObjectId");

const { ensureAuth } = require("../middleware/auth");
const { validateClaim } = require("../middleware/validateClaim");
const claimController = require("../controllers/claimControllers");

router.get("/", ensureAuth, validateObjectId(), claimController.getPostClaims);

router.post(
  "/",
  ensureAuth,
  validateObjectId(),
  validateClaim,
  claimController.createClaim,
);

module.exports = router;

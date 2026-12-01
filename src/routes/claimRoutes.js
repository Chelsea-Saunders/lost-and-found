const express = require("express");
const router = express.Router();
const { validateObjectId } = require("../middleware/validateObjectId");

const { ensureAuth, ensureAdmin } = require("../middleware/auth");
const {
  validateClaim,
  validateClaimStatus,
} = require("../middleware/validateClaim");

const claimController = require("../controllers/claimControllers");

router.get("/", ensureAuth, ensureAdmin, claimController.getAllClaims);
router.get(
  "/:id",
  ensureAuth,
  validateObjectId(),
  claimController.getClaimById,
);
router.put(
  "/:id",
  ensureAuth,
  validateObjectId(),
  validateClaim,
  claimController.updateClaim,
);
router.delete(
  "/:id",
  ensureAuth,
  validateObjectId(),
  claimController.deleteClaim,
);
router.patch(
  "/:id/status",
  ensureAuth,
  validateObjectId(),
  validateClaimStatus,
  claimController.updateClaimStatus,
);

module.exports = router;

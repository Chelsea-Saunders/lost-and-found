const express = require("express");
const router = express.Router();
const { validateObjectId } = require("../middleware/validateObjectId");

const { ensureAuth } = require("../middleware/auth");
const { validateMessage } = require("../middleware/validateMessage");
const { ensureMessageOwner } = require("../middleware/ensureMessageOwner");
const messageController = require("../controllers/messageControllers");

router.get(
  "/claim/:claimId",
  ensureAuth,
  validateObjectId("claimId"),
  messageController.getMessagesByClaim,
);
router.patch(
  "/:messageId/read",
  ensureAuth,
  validateObjectId("messageId"),
  messageController.markMessageAsRead,
);
router.post(
  "/claim/:claimId",
  ensureAuth,
  validateObjectId("claimId"),
  validateMessage,
  messageController.createMessage,
);
// delete route
router.delete(
  "/:id",
  ensureAuth,
  validateObjectId(),
  ensureMessageOwner,
  messageController.deleteMessage,
);

module.exports = router;

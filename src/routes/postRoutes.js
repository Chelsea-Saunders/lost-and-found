const express = require("express");
const router = express.Router();
const { validateObjectId } = require("../middleware/validateObjectId");

const { ensureAuth } = require("../middleware/auth");
const { ensurePostOwner } = require("../middleware/ensurePostOwner");
const { updateStatus } = require("../controllers/updateStatusController");
const { validatePostStatus } = require("../middleware/validatePost.js");

const {
  validateCreatePost,
  validateUpdatePost,
  validateSearchPosts,
} = require("../middleware/validatePost");

const postController = require("../controllers/postControllers");

router.get("/", validateSearchPosts, postController.getAllPosts);
router.get("/:id", validateObjectId(), postController.getPostById);
router.post("/", ensureAuth, validateCreatePost, postController.createPost);

router.put(
  "/:id",
  ensureAuth,
  validateObjectId(),
  ensurePostOwner,
  validateUpdatePost,
  postController.updatePost,
);
router.delete(
  "/:id",
  ensureAuth,
  validateObjectId(),
  ensurePostOwner,
  postController.deletePost,
);

router.patch(
  "/:id/status",
  ensureAuth,
  validateObjectId(),
  ensurePostOwner,
  validatePostStatus,
  updateStatus,
);

module.exports = router;

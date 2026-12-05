const mongoose = require("mongoose");
const Claim = require("../models/Claim");
const Post = require("../models/Post");
const Message = require("../models/Message");
const userTransactions = require("../db/userTransactions");
const isAdmin = (user) => user?.role === "admin";

const isOwner = (ownerId, userId) => String(ownerId) === String(userId);

// create claim
const createClaim = async (req, res) => {
  let session;

  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid post ID",
      });
    }

    session = await mongoose.startSession();

    const result = await session.withTransaction(async () => {
      await userTransactions.lockUser(req.user._id, session);
      const postItem = await Post.findById(req.params.id)
        .session(session);

      if (!postItem) {
        return {
          status: 404,
          body: { message: "Post not found" },
        };
      }

      if (postItem.status === "returned") {
        return {
          status: 409,
          body: { message: "Cannot claim a returned item" },
        };
      }

      if (isOwner(postItem.user, req.user._id)) {
        return {
          status: 403,
          body: { message: "Cannot claim your own post" },
        };
      }

      // Coordinate claim creation with concurrent post deletion.
      await Post.updateOne(
        { _id: postItem._id },
        { $inc: { __v: 1 } },
        { session, timestamps: false }
      );

      const [newClaim] = await Claim.create(
        [
          {
            postId: postItem._id,
            userId: req.user._id,
            proof: req.body.proof,
          },
        ],
        { session }
      );

      return {
        status: 201,
        body: {
          message: "Claim submitted successfully",
          claim: newClaim,
        },
      };
    });

    return res.status(result.status).json(result.body);
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ message: err.message });
    }
    if (err.code === 11000) {
      return res.status(409).json({
        message: "You already claimed this post",
      });
    }

    console.error(err);

    return res.status(500).json({
      message: "Server error",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

const getAllClaims = async (req, res) => {
  try {
    if (!isAdmin(req.user)) {
      return res.status(403).json({
        message: "Admin access required",
      });
    }

    const claims = await Claim.find().sort({ createdAt: -1 }).lean();

    res.json(claims);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Server error",
    });
  }
};

const getClaimById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid claim ID",
      });
    }
    const claim = await Claim.findById(req.params.id);

    if (!claim) {
      return res.status(404).json({
        message: "Claim not found",
      });
    }

    const post = await Post.findById(claim.postId);

    if (!post) {
      return res.status(404).json({
        message: "Post not found",
      });
    }

    const canView =
      isOwner(claim.userId, req.user._id) ||
      isOwner(post.user, req.user._id) ||
      isAdmin(req.user);

    if (!canView) {
      return res.status(403).json({
        message: "Forbidden",
      });
    }

    res.json(claim);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};

const getPostClaims = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid post ID",
      });
    }
    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({
        message: "Post not found",
      });
    }

    const canView = isOwner(post.user, req.user._id) || isAdmin(req.user);

    if (!canView) {
      return res.status(403).json({
        message: "Forbidden",
      });
    }

    const claims = await Claim.find({
      postId: req.params.id,
    })
      .sort({ createdAt: -1 })
      .lean();

    res.json(claims);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};

const updateClaim = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid claim ID",
      });
    }

    const claim = await Claim.findById(req.params.id);

    if (!claim) {
      return res.status(404).json({
        message: "Claim not found",
      });
    }

    const canEdit = isOwner(claim.userId, req.user._id) || isAdmin(req.user);

    if (!canEdit) {
      return res.status(403).json({
        message: "Forbidden",
      });
    }

    if (claim.status !== "pending") {
      return res.status(409).json({
        message: "Only pending claims can be updated",
      });
    }

    const { proof } = req.body;

    if (typeof proof !== "string" || !proof.trim()) {
      return res.status(400).json({
        message: "Valid proof is required",
      });
    }

    claim.proof = proof.trim();

    await claim.save();

    res.json(claim);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};

const deleteClaim = async (req, res) => {
  let session;

  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid claim ID",
      });
    }

    const claim = await Claim.findById(req.params.id);

    if (!claim) {
      return res.status(404).json({
        message: "Claim not found",
      });
    }

    const canDelete =
      isOwner(claim.userId, req.user._id) ||
      isAdmin(req.user);

    if (!canDelete) {
      return res.status(403).json({
        message: "Forbidden",
      });
    }

    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      // Step 1: Delete associated messages.
      await Message.deleteMany(
        { claimId: claim._id },
        { session }
      );

      // Step 2: Delete the claim.
      const deletion = await Claim.deleteOne({ _id: claim._id }, { session });
      if (deletion.deletedCount !== 1) {
        throw Object.assign(new Error("Claim not found"), { status: 404 });
      }
    });

    return res.status(200).json({
      message: "Claim deleted",
    });
  } catch (err) {
    console.error(err);

    return res.status(err.status || 500).json({
      message: err.status ? err.message : "Server error",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

const updateClaimStatus = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid claim ID" });
    }
    const { status, reviewNote } = req.body;

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({ message: "Status must be approved or rejected" });
    }

    const result = await userTransactions.withUserTransaction(req.user._id, async session => {
      const claim = await Claim.findById(req.params.id, null, { session });

      if (!claim) {
        return { status: 404, body: { message: "Claim not found" } };
      }

      const post = await Post.findById(claim.postId, null, { session });

      if (!post) {
        return { status: 404, body: { message: "Post not found" } };
      }

      const canReview = isOwner(post.user, req.user._id) || isAdmin(req.user);

      if (!canReview) {
        return { status: 403, body: { message: "Forbidden" } };
      }

      if (claim.status !== "pending") {
        return { status: 409, body: { message: "Only pending claims can be reviewed" } };
      }

      if (reviewNote !== undefined && typeof reviewNote !== "string") {
        return { status: 400, body: { message: "Review note must be a string" } };
      }

      claim.status = status;
      claim.reviewNote = reviewNote || "";
      claim.reviewedAt = new Date();
      claim.reviewedBy = req.user._id;

      await claim.save({ session });
      return { status: 200, body: claim };
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error(err);
    return res.status(err.status || 500).json({ message: err.status ? err.message : "Server error" });
  }
};

module.exports = {
  createClaim,
  getAllClaims,
  getClaimById,
  getPostClaims,
  updateClaim,
  deleteClaim,
  updateClaimStatus,
};

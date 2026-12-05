const mongoose = require("mongoose");
const Post = require("../models/Post");
const Claim = require("../models/Claim");
const Message = require("../models/Message");
const userTransactions = require("../db/userTransactions");

const getAllPosts = async (req, res) => {
  try {
    const { search, category, status, startDate, endDate } =
      req.searchFilters || {};

    const filter = {};

    // search by keyword
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.$or = [
        { title: { $regex: escapedSearch, $options: "i" } },
        { content: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    // filter by category
    if (category) {
      filter.category = category;
    }

    // filter by status
    if (status) {
      filter.status = status;
    }

    // filter by post created date
    if (startDate || endDate) {
      filter.createdAt = {};

      if (startDate) {
        filter.createdAt.$gte = startDate;
      }

      if (endDate) {
        const endOfDay = new Date(endDate);
        endOfDay.setUTCHours(23, 59, 59, 999);
        filter.createdAt.$lte = endOfDay;
      }
    }
    const posts = await Post.find(filter).sort({ createdAt: -1 });

    res.json(posts);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "Server error",
    });
  }
};

const getPostById = async (req, res) => {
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
    res.status(200).json(post);
  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: "Server error",
    });
  }
};

const createPost = async (req, res) => {
  try {
    const { title, content, category, status } = req.body;

    // only allow lost or found when post is created
    if (status !== undefined && !["lost", "found"].includes(status)) {
      return res.status(400).json({
        message: "Status must be lost or found",
      });
    }

    const newPost = await userTransactions.withUserTransaction(req.user._id, async (session) => {
      const [post] = await Post.create([{
        user: req.user._id, title, content, category, status,
      }], { session });
      return post;
    });

    res.status(201).json(newPost);
  } catch (err) {
    console.error(err);

    if (err.status) {
      return res.status(err.status).json({ message: err.message });
    }
    if (err.name === "ValidationError") {
      return res.status(400).json({
        message: err.message,
      });
    }
    res.status(500).json({
      message: "Server error",
    });
  }
};

const updatePost = async (req, res) => {
  try {
    const { title, content, category, status } = req.body;

    if (
      status !== undefined &&
      !["lost", "found", "returned"].includes(status)
    ) {
      return res.status(400).json({
        message: "Invalid status",
      });
    }

    const post = req.post;

    if (title !== undefined) {
      post.title = title;
    }
    if (content !== undefined) {
      post.content = content;
    }
    if (category !== undefined) {
      post.category = category;
    }
    if (status !== undefined) {
      post.status = status;
    }

    await post.save();

    return res.status(200).json(post);
  } catch (err) {
    console.error(err);

    if (err.name === "ValidationError") {
      return res.status(400).json({
        message: err.message,
      });
    }
    res.status(500).json({
      message: "Server error",
    });
  }
};

const deletePost = async (req, res) => {
  let session;

  try {
    const post = req.post;

    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      // Find all claims associated with the post.
      const claims = await Claim.find({
        postId: post._id,
      })
        .select("_id")
        .session(session);

      const claimIds = claims.map((claim) => claim._id);

      // Step 1: Delete associated messages.
      await Message.deleteMany(
        { claimId: { $in: claimIds } },
        { session }
      );

      // Step 2: Delete associated claims.
      await Claim.deleteMany(
        { postId: post._id },
        { session }
      );

      // Step 3: Delete the post.
      const deletion = await Post.deleteOne({ _id: post._id }, { session });
      if (deletion.deletedCount !== 1) {
        throw Object.assign(new Error("Post not found"), { status: 404 });
      }
    });

    return res.status(200).json({
      message: "Post deleted",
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

module.exports = {
  getAllPosts,
  getPostById,
  createPost,
  updatePost,
  deletePost,
};

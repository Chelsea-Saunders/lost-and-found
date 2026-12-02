const updateStatus = async (req, res) => {
  try {
    const post = req.post; // loaded by ensurePostOwner middleware
    const { status } = req.body;

    const allowedStatus = [
      "lost", 
      "found", 
      "returned"
    ];

    if (
      Object.keys(req.body || {}).length !== 1 ||
      !allowedStatus.includes(status)
    ) {
      return res.status(400).json({
        message: 'Provide only a valid status: lost, found or returned'
      });
    }

    post.status = status;
    await post.save();

    return res.status(200).json({
      message: "Status updated successfully",
      post,
    });
  } catch (err) {
    console.error(err);

    if (err.name === 'ValidationError') {
      return res.status(500).json({
        message: err.message
      });
    }

    res.status(500).json({ 
      message: "Server error" 
    });
  }
};

module.exports = { updateStatus };

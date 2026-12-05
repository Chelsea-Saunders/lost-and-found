const mongoose = require("mongoose");
const User = require("../models/User");

// Reference writers and account deletion touch the same user inside their
// transactions, forcing MongoDB to retry a conflicting operation.
async function lockUser(id, session, { requireAdmin = false, missingStatus = 401 } = {}) {
  const filter = { _id: id, ...(requireAdmin ? { role: "admin" } : {}) };
  const result = await User.updateOne(filter, { $inc: { __v: 1 } }, {
    session, timestamps: false,
  });
  if (result.matchedCount !== 1) {
    throw Object.assign(new Error(requireAdmin ? "Admin access required" : missingStatus === 404 ? "User not found" : "Not logged in"), {
      status: requireAdmin ? 403 : missingStatus,
    });
  }
}

async function withUserTransaction(id, callback, options = {}) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      if (options.lockAdministrators) {
        // Every admin removal writes the same current administrator records.
        // A count alone would allow concurrent removals to both see two admins.
        await User.updateMany({ role: "admin" }, { $inc: { __v: 1 } }, {
          session, timestamps: false,
        });
      }
      await lockUser(id, session, options);
      return callback(session);
    });
  } finally {
    await session.endSession();
  }
}

module.exports = { lockUser, withUserTransaction };

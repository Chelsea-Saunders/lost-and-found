const { test } = require("node:test");
const assert = require("node:assert/strict");

const userTransactions = require('../src/db/userTransactions');
const transactionSession = {};
require('node:test').beforeEach(t => {
    t.mock.method(userTransactions, 'withUserTransaction', async (id, callback) => callback(transactionSession));
    t.mock.method(userTransactions, 'lockUser', async () => {});
});
const mongoose = require("mongoose");
const Claim = require("../src/models/Claim");
const Post = require("../src/models/Post");
const Message = require("../src/models/Message");

const {
  createClaim,
  getAllClaims,
  getClaimById,
  getPostClaims,
  updateClaim,
  deleteClaim,
  updateClaimStatus,
} = require("../src/controllers/claimControllers");

// Mock IDs
const postId = "507f1f77bcf86cd799439011";
const claimId = "507f1f77bcf86cd799439012";
const claimantId = "507f1f77bcf86cd799439013";
const ownerId = "507f1f77bcf86cd799439014";
const otherUserId = "507f1f77bcf86cd799439015";

const proof = "The item has my initials engraved on it.";

// Mock request and response objects
function createMocks({
  id = claimId,
  userId = claimantId,
  role = "user",
  body = {},
} = {}) {
  const req = {
    params: { id },
    user: { _id: userId, role },
    body,
  };

  const res = {
    statusCode: 200,
    body: undefined,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(data) {
      this.body = data;
      return this;
    },
  };

  return { req, res };
}

// Mock post
function createPost(status = "found") {
  return {
    _id: postId,
    user: ownerId,
    status,
  };
}

// Mock claim
function createMockClaim(status = "pending") {
  return {
    _id: claimId,
    postId,
    userId: claimantId,
    proof,
    status,
  };
}

// Mock MongoDB transaction
function mockTransaction(t) {
  const session = {
    withTransaction: t.mock.fn(async (callback) => callback()),
    endSession: t.mock.fn(async () => {}),
  };

  const startSession = t.mock.method(
    mongoose,
    "startSession",
    async () => session
  );

  return { session, startSession };
}

// Mock post lookup and coordination write
function mockClaimCreation(t, session, post = createPost()) {
  const sessionQuery = t.mock.fn(async (receivedSession) => {
    assert.equal(receivedSession, session);
    return post;
  });

  const findById = t.mock.method(Post, "findById", () => ({
    session: sessionQuery,
  }));

  const updateOne = t.mock.method(Post, "updateOne", async () => ({
    acknowledged: true,
    matchedCount: 1,
    modifiedCount: 1,
  }));

  return { findById, sessionQuery, updateOne };
}

// CREATE CLAIM TESTS

test("controller create a claim successfully", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  const claim = createMockClaim();
  const { session, startSession } = mockTransaction(t);

  const { findById, sessionQuery, updateOne } =
    mockClaimCreation(t, session);

  const create = t.mock.method(
    Claim,
    "create",
    async () => [claim]
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    message: "Claim submitted successfully",
    claim,
  });

  assert.equal(startSession.mock.callCount(), 1);
  assert.equal(session.withTransaction.mock.callCount(), 1);
  assert.deepEqual(userTransactions.lockUser.mock.calls[0].arguments, [claimantId, session]);

  assert.deepEqual(
    findById.mock.calls[0].arguments,
    [postId]
  );

  assert.equal(sessionQuery.mock.callCount(), 1);

  assert.equal(updateOne.mock.callCount(), 1);
  assert.deepEqual(updateOne.mock.calls[0].arguments, [
    { _id: postId },
    { $inc: { __v: 1 } },
    { session, timestamps: false },
  ]);

  assert.equal(create.mock.callCount(), 1);
  assert.deepEqual(create.mock.calls[0].arguments, [
    [
      {
        postId,
        userId: claimantId,
        proof,
      },
    ],
    { session },
  ]);

  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller rejects an invalid post ID", async (t) => {
  const { req, res } = createMocks({
    id: "invalid-id",
    body: { proof },
  });

  const { startSession } = mockTransaction(t);

  await createClaim(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Invalid post ID");
  assert.equal(startSession.mock.callCount(), 0);
});

test("controller returns 404 when post does not exist", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  const { session } = mockTransaction(t);

  const { updateOne } = mockClaimCreation(t, session, null);

  const create = t.mock.method(
    Claim,
    "create",
    async () => {}
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, "Post not found");
  assert.equal(updateOne.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller rejects claims on returned items", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  const { session } = mockTransaction(t);

  const { updateOne } = mockClaimCreation(
    t,
    session,
    createPost("returned")
  );

  const create = t.mock.method(
    Claim,
    "create",
    async () => {}
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, "Cannot claim a returned item");
  assert.equal(updateOne.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller prevents users from claiming their own posts", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    userId: ownerId,
    body: { proof },
  });

  const { session } = mockTransaction(t);

  const { updateOne } = mockClaimCreation(t, session);

  const create = t.mock.method(
    Claim,
    "create",
    async () => {}
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Cannot claim your own post");
  assert.equal(updateOne.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller rejects duplicate claims", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  const { session } = mockTransaction(t);

  mockClaimCreation(t, session);

  t.mock.method(Claim, "create", async () => {
    const error = new Error("Duplicate claim");
    error.code = 11000;
    throw error;
  });

  await createClaim(req, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, "You already claimed this post");
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller does not create a claim when the parent coordination write fails", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  t.mock.method(console, "error", () => {});

  const { session } = mockTransaction(t);

  t.mock.method(Post, "findById", () => ({
    session: async () => createPost(),
  }));

  const updateOne = t.mock.method(
    Post,
    "updateOne",
    async () => {
      throw new Error("Parent coordination write failed");
    }
  );

  const create = t.mock.method(
    Claim,
    "create",
    async () => {}
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Server error");
  assert.equal(updateOne.mock.callCount(), 1);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller returns 500 when the claim creation session cannot start", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  t.mock.method(console, "error", () => {});

  const startSession = t.mock.method(
    mongoose,
    "startSession",
    async () => {
      throw new Error("Session startup failed");
    }
  );

  const findById = t.mock.method(
    Post,
    "findById",
    () => {}
  );

  const create = t.mock.method(
    Claim,
    "create",
    async () => {}
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Server error");
  assert.equal(startSession.mock.callCount(), 1);
  assert.equal(findById.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
});

test("controller does not return success when claim creation fails to commit", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  t.mock.method(console, "error", () => {});

  const session = {
    withTransaction: t.mock.fn(async (callback) => {
      await callback();
      throw new Error("Transaction commit failed");
    }),
    endSession: t.mock.fn(async () => {}),
  };

  t.mock.method(
    mongoose,
    "startSession",
    async () => session
  );

  mockClaimCreation(t, session);

  const create = t.mock.method(
    Claim,
    "create",
    async () => [createMockClaim()]
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Server error");
  assert.equal(create.mock.callCount(), 1);
  assert.equal(session.endSession.mock.callCount(), 1);
});

// GET ALL CLAIMS TESTS

test("controller allows administrators to retrieve all claims", async (t) => {
  const { req, res } = createMocks({ role: "admin" });
  const claims = [createMockClaim()];

  t.mock.method(Claim, "find", () => ({
    sort: () => ({
      lean: async () => claims,
    }),
  }));

  await getAllClaims(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, claims);
});

test("controller prevents regular users from retrieving all claims", async () => {
  const { req, res } = createMocks();

  await getAllClaims(req, res);

  assert.equal(res.statusCode, 403);
});

// GET CLAIM BY ID TESTS

test("controller allows claimant to retrieve their claim", async (t) => {
  const { req, res } = createMocks();
  const claim = createMockClaim();

  t.mock.method(Claim, "findById", async () => claim);
  t.mock.method(Post, "findById", async () => createPost());

  await getClaimById(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, claim);
});

test("controller allows post owner to retrieve a claim", async (t) => {
  const { req, res } = createMocks({ userId: ownerId });
  const claim = createMockClaim();

  t.mock.method(Claim, "findById", async () => claim);
  t.mock.method(Post, "findById", async () => createPost());

  await getClaimById(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, claim);
});

test("controller prevents unauthorized access to private claims", async (t) => {
  const { req, res } = createMocks({ userId: otherUserId });

  t.mock.method(Claim, "findById", async () => createMockClaim());
  t.mock.method(Post, "findById", async () => createPost());

  await getClaimById(req, res);

  assert.equal(res.statusCode, 403);
});

test("controller returns 404 when claim does not exist", async (t) => {
  const { req, res } = createMocks();

  t.mock.method(Claim, "findById", async () => null);

  await getClaimById(req, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, "Claim not found");
});

// GET POST CLAIMS TESTS

test("controller allows post owner to retrieve post claims", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    userId: ownerId,
  });

  const claims = [createMockClaim()];

  t.mock.method(Post, "findById", async () => createPost());

  t.mock.method(Claim, "find", () => ({
    sort: () => ({
      lean: async () => claims,
    }),
  }));

  await getPostClaims(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, claims);
});

test("controller prevents unauthorized users from listing post claims", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    userId: otherUserId,
  });

  t.mock.method(Post, "findById", async () => createPost());

  await getPostClaims(req, res);

  assert.equal(res.statusCode, 403);
});

// UPDATE CLAIM TESTS

test("controller allows claimant to update pending proof", async (t) => {
  const newProof = "There is a scratch on the back of the item.";

  const { req, res } = createMocks({
    body: { proof: newProof },
  });

  const claim = createMockClaim();
  claim.save = t.mock.fn(async () => claim);

  t.mock.method(Claim, "findById", async () => claim);

  await updateClaim(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(claim.proof, newProof);
  assert.equal(claim.save.mock.callCount(), 1);
});

test("controller prevents unauthorized claim updates", async (t) => {
  const { req, res } = createMocks({
    userId: otherUserId,
    body: { proof },
  });

  t.mock.method(Claim, "findById", async () => createMockClaim());

  await updateClaim(req, res);

  assert.equal(res.statusCode, 403);
});

test("controller prevents updates to reviewed claims", async (t) => {
  const { req, res } = createMocks({
    body: { proof },
  });

  t.mock.method(Claim, "findById", async () => createMockClaim("approved"));

  await updateClaim(req, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, "Only pending claims can be updated");
});

// DELETE CLAIM TESTS

test("controller allows claimant to delete their claim", async (t) => {
  const { req, res } = createMocks();

  const claim = createMockClaim();
  const deletionOrder = [];

  const { session, startSession } = mockTransaction(t);

  const deleteClaimQuery = t.mock.method(Claim, "deleteOne", async () => {
    deletionOrder.push("claim");

    return { deletedCount: 1 };
});

  t.mock.method(Claim, "findById", async () => claim);

  const deleteMessages = t.mock.method(
    Message,
    "deleteMany",
    async () => {
      deletionOrder.push("messages");
    }
  );

  await deleteClaim(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.message, "Claim deleted");

  assert.equal(startSession.mock.callCount(), 1);
  assert.equal(session.withTransaction.mock.callCount(), 1);

  assert.equal(deleteMessages.mock.callCount(), 1);
  assert.deepEqual(deleteMessages.mock.calls[0].arguments, [
    { claimId: claim._id },
    { session },
  ]);

  assert.equal(deleteClaimQuery.mock.callCount(), 1);
  assert.deepEqual(deleteClaimQuery.mock.calls[0].arguments, [
    { _id: claim._id }, { session },
  ]);

  assert.deepEqual(deletionOrder, [
    "messages",
    "claim",
  ]);

  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller keeps the claim when deleting its messages fails", async (t) => {
  const { req, res } = createMocks();

  t.mock.method(console, "error", () => {});

  const { session } = mockTransaction(t);

  const claim = createMockClaim();
  const deleteClaimQuery = t.mock.method(Claim, "deleteOne", async () => {
    return { deletedCount: 1 };
});

  t.mock.method(Claim, "findById", async () => claim);

  const deleteMessages = t.mock.method(
    Message,
    "deleteMany",
    async () => {
      throw new Error("Database error");
    }
  );

  await deleteClaim(req, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Server error");
  assert.equal(deleteMessages.mock.callCount(), 1);
  assert.equal(deleteClaimQuery.mock.callCount(), 0);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller prevents unauthorized claim deletion", async (t) => {
  const { req, res } = createMocks({ userId: otherUserId });

  const { startSession } = mockTransaction(t);

  const claim = createMockClaim();
  const deleteClaimQuery = t.mock.method(Claim, "deleteOne", async () => {
    return { deletedCount: 1 };
});

  t.mock.method(Claim, "findById", async () => claim);

  const deleteMessages = t.mock.method(
    Message,
    "deleteMany",
    async () => {}
  );

  await deleteClaim(req, res);

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "Forbidden");
  assert.equal(startSession.mock.callCount(), 0);
  assert.equal(deleteMessages.mock.callCount(), 0);
  assert.equal(deleteClaimQuery.mock.callCount(), 0);
});

test("controller allows administrators to delete claims and their messages", async (t) => {
  const { req, res } = createMocks({
    userId: otherUserId,
    role: "admin",
  });

  const { session } = mockTransaction(t);

  const claim = createMockClaim();
  const deleteClaimQuery = t.mock.method(Claim, "deleteOne", async () => {
    return { deletedCount: 1 };
});

  t.mock.method(Claim, "findById", async () => claim);

  const deleteMessages = t.mock.method(
    Message,
    "deleteMany",
    async () => {}
  );

  await deleteClaim(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.message, "Claim deleted");

  assert.deepEqual(deleteMessages.mock.calls[0].arguments, [
    { claimId },
    { session },
  ]);

  assert.deepEqual(deleteClaimQuery.mock.calls[0].arguments, [
    { _id: claim._id }, { session },
  ]);

  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller returns 404 when deleting a missing claim", async (t) => {
  const { req, res } = createMocks();

  const { startSession } = mockTransaction(t);

  t.mock.method(Claim, "findById", async () => null);

  const deleteMessages = t.mock.method(
    Message,
    "deleteMany",
    async () => {}
  );

  await deleteClaim(req, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, "Claim not found");
  assert.equal(startSession.mock.callCount(), 0);
  assert.equal(deleteMessages.mock.callCount(), 0);
});

test("controller returns 500 when deleting the claim itself fails", async (t) => {
  const { req, res } = createMocks();

  t.mock.method(console, "error", () => {});

  const { session } = mockTransaction(t);

  const claim = createMockClaim();

  const deleteClaimQuery = t.mock.method(Claim, "deleteOne", async () => {
    throw new Error("Claim deletion failed");
  });

  t.mock.method(Claim, "findById", async () => claim);

  const deleteMessages = t.mock.method(
    Message,
    "deleteMany",
    async () => {}
  );

  await deleteClaim(req, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Server error");
  assert.equal(deleteMessages.mock.callCount(), 1);
  assert.equal(deleteClaimQuery.mock.callCount(), 1);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test("controller does not return success when claim deletion fails to commit", async (t) => {
  const { req, res } = createMocks();

  t.mock.method(console, "error", () => {});

  const session = {
    withTransaction: t.mock.fn(async (callback) => {
      await callback();
      throw new Error("Transaction commit failed");
    }),
    endSession: t.mock.fn(async () => {}),
  };

  t.mock.method(
    mongoose,
    "startSession",
    async () => session
  );

  const claim = createMockClaim();
  const deleteClaimQuery = t.mock.method(Claim, "deleteOne", async () => {
    return { deletedCount: 1 };
});

  t.mock.method(Claim, "findById", async () => claim);

  const deleteMessages = t.mock.method(
    Message,
    "deleteMany",
    async () => {}
  );

  await deleteClaim(req, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Server error");
  assert.equal(deleteMessages.mock.callCount(), 1);
  assert.equal(deleteClaimQuery.mock.callCount(), 1);
  assert.equal(session.endSession.mock.callCount(), 1);
});

// CLAIM STATUS TESTS

test("controller allows post owner to approve a pending claim", async (t) => {
  const { req, res } = createMocks({
    userId: ownerId,
    body: {
      status: "approved",
      reviewNote: "Ownership confirmed.",
    },
  });

  const claim = createMockClaim();
  claim.save = t.mock.fn(async () => claim);

  t.mock.method(Claim, "findById", async () => claim);
  t.mock.method(Post, "findById", async () => createPost());

  await updateClaimStatus(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(userTransactions.withUserTransaction.mock.calls[0].arguments[0], ownerId);
  assert.equal(claim.save.mock.calls[0].arguments[0].session, transactionSession);
  assert.equal(claim.status, "approved");
  assert.equal(claim.reviewNote, "Ownership confirmed.");
  assert.equal(claim.reviewedBy, ownerId);
  assert.ok(claim.reviewedAt instanceof Date);
  assert.equal(claim.save.mock.callCount(), 1);
});

test("controller allows post owner to reject a pending claim", async (t) => {
  const { req, res } = createMocks({
    userId: ownerId,
    body: { status: "rejected" },
  });

  const claim = createMockClaim();
  claim.save = t.mock.fn(async () => claim);

  t.mock.method(Claim, "findById", async () => claim);
  t.mock.method(Post, "findById", async () => createPost());

  await updateClaimStatus(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(claim.status, "rejected");
  assert.equal(claim.save.mock.callCount(), 1);
});

test("controller prevents claimants from approving their own claims", async (t) => {
  const { req, res } = createMocks({
    body: { status: "approved" },
  });

  t.mock.method(Claim, "findById", async () => createMockClaim());
  t.mock.method(Post, "findById", async () => createPost());

  await updateClaimStatus(req, res);

  assert.equal(res.statusCode, 403);
});

test("controller rejects invalid claim status", async () => {
  const { req, res } = createMocks({
    userId: ownerId,
    body: { status: "invalid" },
  });

  await updateClaimStatus(req, res);

  assert.equal(res.statusCode, 400);
});

test("controller prevents reviewing an already reviewed claim", async (t) => {
  const { req, res } = createMocks({
    userId: ownerId,
    body: { status: "rejected" },
  });

  t.mock.method(Claim, "findById", async () => createMockClaim("approved"));
  t.mock.method(Post, "findById", async () => createPost());

  await updateClaimStatus(req, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, "Only pending claims can be reviewed");
});

// INVALID ID TESTS

const invalidIdTests = [
  ["getClaimById", getClaimById, "Invalid claim ID"],
  ["getPostClaims", getPostClaims, "Invalid post ID"],
  ["updateClaim", updateClaim, "Invalid claim ID"],
  ["deleteClaim", deleteClaim, "Invalid claim ID"],
  ["updateClaimStatus", updateClaimStatus, "Invalid claim ID"],
];

for (const [name, controller, message] of invalidIdTests) {
  test(`${name} rejects malformed IDs`, async () => {
    const { req, res } = createMocks({
      id: "invalid-id",
    });

    await controller(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, message);
  });
}

// SERVER ERROR TEST

test("controller returns 500 when a database error occurs", async (t) => {
  const { req, res } = createMocks({
    id: postId,
    body: { proof },
  });

  t.mock.method(console, "error", () => {});

  const { session } = mockTransaction(t);

  t.mock.method(Post, "findById", () => ({
    session: async () => {
      throw new Error("Database error");
    },
  }));

  const create = t.mock.method(
    Claim,
    "create",
    async () => {}
  );

  await createClaim(req, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Server error");
  assert.equal(create.mock.callCount(), 0);
  assert.equal(session.endSession.mock.callCount(), 1);
});

test('claim cascade repeats the parent delete after transaction rollback and retry', async t => {
    const parent = Claim.hydrate(createMockClaim());
    let parentExists = true;
    let messagesExist = true;
    let attempts = 0;
    const session = {
        hasEnded: false,
        async withTransaction(callback) {
            await callback();
            // The first commit aborts: restore database state, but retain the
            // Mongoose document's in-memory state exactly as the driver does.
            parentExists = true;
            messagesExist = true;
            return callback();
        },
        async endSession() { this.hasEnded = true; },
    };
    t.mock.method(mongoose, 'startSession', async () => session);
    t.mock.method(Claim, 'findById', async () => parent);
    t.mock.method(Message, 'deleteMany', async () => { messagesExist = false; return { deletedCount: 1 }; });
    t.mock.method(Claim.collection, 'deleteOne', async () => {
        attempts++;
        parentExists = false;
        return { acknowledged: true, deletedCount: 1 };
    });
    const { req, res } = createMocks();
    await deleteClaim(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(attempts, 2);
    assert.equal(parentExists, false);
    assert.equal(messagesExist, false);
    assert.equal(session.hasEnded, true);
});

test('claim cascade does not report success when the parent no longer exists', async t => {
    const parent = createMockClaim();
    const { session } = mockTransaction(t);
    t.mock.method(Claim, 'findById', async () => parent);
    t.mock.method(Message, 'deleteMany', async () => ({ deletedCount: 0 }));
    t.mock.method(Claim, 'deleteOne', async () => ({ deletedCount: 0 }));
    t.mock.method(console, 'error', () => {});
    const { req, res } = createMocks();
    await deleteClaim(req, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'Claim not found');
    assert.equal(session.endSession.mock.callCount(), 1);
});

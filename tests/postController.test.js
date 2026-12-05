const { test } = require('node:test');
const assert = require('node:assert/strict');

const userTransactions = require('../src/db/userTransactions');
const transactionSession = {};
require('node:test').beforeEach(t => {
    t.mock.method(userTransactions, 'withUserTransaction', async (id, callback) => callback(transactionSession));
    t.mock.method(userTransactions, 'lockUser', async () => {});
});
const mongoose = require('mongoose');
const Post = require('../src/models/Post');
const Claim = require('../src/models/Claim');
const Message = require('../src/models/Message');

const {
    getPostById,
    createPost,
    updatePost,
    deletePost
} = require('../src/controllers/postControllers');

// Mock IDs
const postId = '507f1f77bcf86cd799439011';
const userId = '507f1f77bcf86cd799439012';

// Mock request and response objects
function createMocks({
    id = postId,
    body = {},
    post
} = {}) {
    const req = {
        params: { id },
        user: { _id: userId, role: 'user' },
        body,
        post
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
        }
    };

    return { req, res };
}

// Mock MongoDB transaction session
function mockTransaction(t) {
    const session = {
        withTransaction: t.mock.fn(
            async (callback) => callback()
        ),
        endSession: t.mock.fn(async () => {})
    };

    const startSession = t.mock.method(
        mongoose,
        'startSession',
        async () => session
    );

    return { session, startSession };
}

// Mock claim lookup with transaction support
function mockClaimLookup(t, session, claimIds = []) {
    const sessionQuery = t.mock.fn(async (receivedSession) => {
        assert.equal(receivedSession, session);

        return claimIds.map(id => ({
            _id: id
        }));
    });

    const select = t.mock.fn(() => ({
        session: sessionQuery
    }));

    const find = t.mock.method(Claim, 'find', () => ({
        select
    }));

    return { find, select, sessionQuery };
}

// CREATE POST TESTS

test('controller successfully creates a lost post', async (t) => {
    const body = {
        title: 'Lost wallet',
        content: 'Black wallet lost near the library.',
        category: 'other',
        status: 'lost'
    };

    const { req, res } = createMocks({ body });

    const newPost = {
        _id: postId,
        user: userId,
        ...body
    };

    const create = t.mock.method(
        Post,
        'create',
        async () => [newPost]
    );

    await createPost(req, res);

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, newPost);
    assert.equal(create.mock.callCount(), 1);

    assert.deepEqual(create.mock.calls[0].arguments[0][0], {
        user: userId,
        ...body
    });
});

test('controller successfully creates a found post', async (t) => {
    const body = {
        title: 'Found ring',
        content: 'Silver ring found near the parking lot.',
        category: 'jewelry',
        status: 'found'
    };

    const { req, res } = createMocks({ body });

    const newPost = {
        _id: postId,
        user: userId,
        ...body
    };

    const create = t.mock.method(
        Post,
        'create',
        async () => [newPost]
    );

    await createPost(req, res);

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, newPost);
    assert.equal(create.mock.callCount(), 1);

    assert.deepEqual(create.mock.calls[0].arguments[0][0], {
        user: userId,
        ...body
    });
});

test('controller rejects returned status during post creation', async (t) => {
    const { req, res } = createMocks({
        body: {
            title: 'Returned wallet',
            content: 'Wallet returned to its owner.',
            category: 'other',
            status: 'returned'
        }
    });

    const create = t.mock.method(
        Post,
        'create',
        async () => {}
    );

    await createPost(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Status must be lost or found'
    );
    assert.equal(create.mock.callCount(), 0);
});

test('controller uses the authenticated user instead of a supplied user ID', async (t) => {
    const body = {
        title: 'Lost jacket',
        content: 'Blue jacket lost near campus.',
        category: 'clothing',
        status: 'lost',
        user: '507f1f77bcf86cd799439013'
    };

    const { req, res } = createMocks({ body });

    const create = t.mock.method(
        Post,
        'create',
        async ([data]) => [{
            _id: postId,
            ...data
        }]
    );

    await createPost(req, res);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.user, userId);

    assert.equal(
        create.mock.calls[0].arguments[0][0].user,
        userId
    );
});

test('controller returns 400 when post creation fails validation', async (t) => {
    const { req, res } = createMocks({
        body: {
            title: '',
            content: 'Lost item description.',
            category: 'other',
            status: 'lost'
        }
    });

    t.mock.method(console, 'error', () => {});

    const error = new mongoose.Error.ValidationError();

    t.mock.method(Post, 'create', async () => {
        throw error;
    });

    await createPost(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, error.message);
});

test('controller returns 500 when post creation encounters a database error', async (t) => {
    const { req, res } = createMocks({
        body: {
            title: 'Lost wallet',
            content: 'Black wallet lost near the library.',
            category: 'other',
            status: 'lost'
        }
    });

    t.mock.method(console, 'error', () => {});

    t.mock.method(Post, 'create', async () => {
        throw new Error('Database error');
    });

    await createPost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
});

// Mock existing post
function createMockPost() {
    return {
        _id: postId,
        user: userId,
        title: 'Lost wallet',
        content: 'Black wallet lost near the library.',
        category: 'other',
        status: 'lost'
    };
}

// UPDATE POST TESTS

test('controller successfully updates an existing post', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks({
        post,
        body: {
            title: 'Updated wallet',
            content: 'Wallet last seen near campus.',
            category: 'other',
            status: 'found'
        }
    });

    await updatePost(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(post.title, 'Updated wallet');
    assert.equal(post.content, 'Wallet last seen near campus.');
    assert.equal(post.category, 'other');
    assert.equal(post.status, 'found');
    assert.equal(post.save.mock.callCount(), 1);
    assert.deepEqual(res.body, post);
});

test('controller allows a category-only update', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks({
        post,
        body: {
            category: 'clothing'
        }
    });

    await updatePost(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(post.category, 'clothing');
    assert.equal(post.title, 'Lost wallet');
    assert.equal(post.content, 'Black wallet lost near the library.');
    assert.equal(post.status, 'lost');
    assert.equal(post.save.mock.callCount(), 1);
});

test('controller preserves fields omitted from an update', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks({
        post,
        body: {
            title: 'Updated wallet title'
        }
    });

    await updatePost(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(post.title, 'Updated wallet title');
    assert.equal(post.content, 'Black wallet lost near the library.');
    assert.equal(post.category, 'other');
    assert.equal(post.status, 'lost');
    assert.equal(post.user, userId);
    assert.equal(post.save.mock.callCount(), 1);
});

test('controller rejects an invalid post update status', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks({
        post,
        body: {
            status: 'invalid-status'
        }
    });

    await updatePost(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid status');
    assert.equal(post.status, 'lost');
    assert.equal(post.save.mock.callCount(), 0);
});

test('controller returns 400 when post update fails validation', async (t) => {
    const post = createMockPost();

    const error = new mongoose.Error.ValidationError();

    t.mock.method(console, 'error', () => {});

    post.save = t.mock.fn(async () => {
        throw error;
    });

    const { req, res } = createMocks({
        post,
        body: {
            category: 'invalid-category'
        }
    });

    await updatePost(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, error.message);
    assert.equal(post.save.mock.callCount(), 1);
});

test('controller returns 500 when post update encounters a database error', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    post.save = t.mock.fn(async () => {
        throw new Error('Database error');
    });

    const { req, res } = createMocks({
        post,
        body: {
            title: 'Updated wallet'
        }
    });

    await updatePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(post.save.mock.callCount(), 1);
});

// DELETE POST TESTS

test('controller deletes a post together with its claims and messages', async (t) => {
    const post = createMockPost();

    const claimIds = [
        '507f1f77bcf86cd799439021',
        '507f1f77bcf86cd799439022'
    ];

    const deletionOrder = [];

    const { session, startSession } = mockTransaction(t);

    const { find, select, sessionQuery } = mockClaimLookup(
        t,
        session,
        claimIds
    );

    const deletePostQuery = t.mock.method(Post, "deleteOne", async () => {
        deletionOrder.push('post');

        return { deletedCount: 1 };
});

    const deleteMessages = t.mock.method(
        Message,
        'deleteMany',
        async () => {
            deletionOrder.push('messages');
        }
    );

    const deleteClaims = t.mock.method(
        Claim,
        'deleteMany',
        async () => {
            deletionOrder.push('claims');
        }
    );

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Post deleted');

    assert.equal(startSession.mock.callCount(), 1);
    assert.equal(session.withTransaction.mock.callCount(), 1);

    // Find only claims associated with this post.
    assert.equal(find.mock.callCount(), 1);
    assert.deepEqual(
        find.mock.calls[0].arguments,
        [{ postId: post._id }]
    );

    assert.deepEqual(
        select.mock.calls[0].arguments,
        ['_id']
    );

    assert.equal(sessionQuery.mock.callCount(), 1);

    // Delete messages for exactly this post's claims.
    assert.equal(deleteMessages.mock.callCount(), 1);
    assert.deepEqual(
        deleteMessages.mock.calls[0].arguments,
        [
            { claimId: { $in: claimIds } },
            { session }
        ]
    );

    // Delete claims for exactly this post.
    assert.equal(deleteClaims.mock.callCount(), 1);
    assert.deepEqual(
        deleteClaims.mock.calls[0].arguments,
        [
            { postId: post._id },
            { session }
        ]
    );

    // Delete the post using the same transaction.
    assert.equal(deletePostQuery.mock.callCount(), 1);
    assert.deepEqual(
        deletePostQuery.mock.calls[0].arguments,
        [{ _id: post._id }, { session }]
    );

    // Verify the correct deletion order.
    assert.deepEqual(deletionOrder, [
        'messages',
        'claims',
        'post'
    ]);

    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller deletes a post that has no claims', async (t) => {
    const post = createMockPost();

    const { session } = mockTransaction(t);

    const deletePostQuery = t.mock.method(Post, "deleteOne", async () => {
        return { deletedCount: 1 };
});

    mockClaimLookup(t, session);

    const deleteMessages = t.mock.method(
        Message,
        'deleteMany',
        async () => {}
    );

    const deleteClaims = t.mock.method(
        Claim,
        'deleteMany',
        async () => {}
    );

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Post deleted');

    assert.deepEqual(
        deleteMessages.mock.calls[0].arguments,
        [
            { claimId: { $in: [] } },
            { session }
        ]
    );

    assert.deepEqual(
        deleteClaims.mock.calls[0].arguments,
        [
            { postId: post._id },
            { session }
        ]
    );

    assert.equal(deletePostQuery.mock.callCount(), 1);
    assert.equal(session.withTransaction.mock.callCount(), 1);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller keeps the post when deleting its related records fails', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    const { session } = mockTransaction(t);

    const deletePostQuery = t.mock.method(Post, "deleteOne", async () => {
        return { deletedCount: 1 };
});

    mockClaimLookup(t, session, [
        '507f1f77bcf86cd799439021'
    ]);

    const deleteMessages = t.mock.method(
        Message,
        'deleteMany',
        async () => {
            throw new Error('Database error');
        }
    );

    const deleteClaims = t.mock.method(
        Claim,
        'deleteMany',
        async () => {}
    );

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');

    assert.equal(deleteMessages.mock.callCount(), 1);

    // Claims and post must not be deleted after cleanup fails.
    assert.equal(deleteClaims.mock.callCount(), 0);
    assert.equal(deletePostQuery.mock.callCount(), 0);

    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller returns 500 when post deletion encounters a database error', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    const { session } = mockTransaction(t);

    const deletePostQuery = t.mock.method(Post, "deleteOne", async () => {
        throw new Error('Database error');
    });

    mockClaimLookup(t, session);

    const deleteMessages = t.mock.method(
        Message,
        'deleteMany',
        async () => {}
    );

    const deleteClaims = t.mock.method(
        Claim,
        'deleteMany',
        async () => {}
    );

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');

    assert.equal(deleteMessages.mock.callCount(), 1);
    assert.equal(deleteClaims.mock.callCount(), 1);
    assert.equal(deletePostQuery.mock.callCount(), 1);

    assert.equal(session.withTransaction.mock.callCount(), 1);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller does not delete the post when claim deletion fails', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    const { session } = mockTransaction(t);

    const deletePostQuery = t.mock.method(Post, "deleteOne", async () => {
        return { deletedCount: 1 };
});

    mockClaimLookup(t, session, [
        '507f1f77bcf86cd799439021'
    ]);

    const deleteMessages = t.mock.method(
        Message,
        'deleteMany',
        async () => {}
    );

    const deleteClaims = t.mock.method(
        Claim,
        'deleteMany',
        async () => {
            throw new Error('Claim deletion failed');
        }
    );

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');

    assert.equal(deleteMessages.mock.callCount(), 1);
    assert.equal(deleteClaims.mock.callCount(), 1);
    assert.equal(deletePostQuery.mock.callCount(), 0);

    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller returns 500 when the deletion transaction cannot start', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    const deletePostQuery = t.mock.method(Post, "deleteOne", async () => {
        return { deletedCount: 1 };
});

    const startSession = t.mock.method(
        mongoose,
        'startSession',
        async () => {
            throw new Error('Session startup failed');
        }
    );

    const find = t.mock.method(
        Claim,
        'find',
        () => {}
    );

    const deleteMessages = t.mock.method(
        Message,
        'deleteMany',
        async () => {}
    );

    const deleteClaims = t.mock.method(
        Claim,
        'deleteMany',
        async () => {}
    );

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');

    assert.equal(startSession.mock.callCount(), 1);
    assert.equal(find.mock.callCount(), 0);
    assert.equal(deleteMessages.mock.callCount(), 0);
    assert.equal(deleteClaims.mock.callCount(), 0);
    assert.equal(deletePostQuery.mock.callCount(), 0);
});

test('controller does not return success when the deletion transaction fails to commit', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    const session = {
        withTransaction: t.mock.fn(async (callback) => {
            await callback();

            throw new Error('Transaction commit failed');
        }),
        endSession: t.mock.fn(async () => {})
    };

    t.mock.method(
        mongoose,
        'startSession',
        async () => session
    );

    mockClaimLookup(t, session, [
        '507f1f77bcf86cd799439021'
    ]);

    const deleteMessages = t.mock.method(
        Message,
        'deleteMany',
        async () => {}
    );

    const deleteClaims = t.mock.method(
        Claim,
        'deleteMany',
        async () => {}
    );

    const deletePostQuery = t.mock.method(Post, "deleteOne", async () => {
        return { deletedCount: 1 };
});

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');

    assert.equal(deleteMessages.mock.callCount(), 1);
    assert.equal(deleteClaims.mock.callCount(), 1);
    assert.equal(deletePostQuery.mock.callCount(), 1);

    assert.equal(session.withTransaction.mock.callCount(), 1);
    assert.equal(session.endSession.mock.callCount(), 1);
});

// GET POST BY ID TESTS

test('controller successfully retrieves a post by ID', async (t) => {
    const post = createMockPost();

    const findById = t.mock.method(
        Post,
        'findById',
        async () => post
    );

    const { req, res } = createMocks({
        id: postId
    });

    await getPostById(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, post);
    assert.equal(findById.mock.callCount(), 1);

    assert.deepEqual(
        findById.mock.calls[0].arguments,
        [postId]
    );
});

test('controller rejects a malformed post ID during retrieval', async (t) => {
    const findById = t.mock.method(
        Post,
        'findById',
        async () => null
    );

    const { req, res } = createMocks({
        id: 'invalid-id'
    });

    await getPostById(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid post ID');
    assert.equal(findById.mock.callCount(), 0);
});

test('controller returns 404 when the requested post does not exist', async (t) => {
    const missingId = '00000000000000000000abcd';

    const findById = t.mock.method(
        Post,
        'findById',
        async () => null
    );

    const { req, res } = createMocks({
        id: missingId
    });

    await getPostById(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'Post not found');
    assert.equal(findById.mock.callCount(), 1);

    assert.deepEqual(
        findById.mock.calls[0].arguments,
        [missingId]
    );
});

test('controller returns 500 when retrieving a post encounters a database error', async (t) => {
    t.mock.method(console, 'error', () => {});

    const findById = t.mock.method(
        Post,
        'findById',
        async () => {
            throw new Error('Database error');
        }
    );

    const { req, res } = createMocks({
        id: postId
    });

    await getPostById(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(findById.mock.callCount(), 1);
});

test('post cascade repeats the parent delete after transaction rollback and retry', async t => {
    const parent = Post.hydrate(createMockPost());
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
    mockClaimLookup(t, session, ['507f1f77bcf86cd799439021']);
    t.mock.method(Claim, 'deleteMany', async () => ({ deletedCount: 1 }));
    t.mock.method(Message, 'deleteMany', async () => { messagesExist = false; return { deletedCount: 1 }; });
    t.mock.method(Post.collection, 'deleteOne', async () => {
        attempts++;
        parentExists = false;
        return { acknowledged: true, deletedCount: 1 };
    });
    const { req, res } = createMocks({ post: parent });
    await deletePost(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(attempts, 2);
    assert.equal(parentExists, false);
    assert.equal(messagesExist, false);
    assert.equal(session.hasEnded, true);
});

test('post cascade does not report success when the parent no longer exists', async t => {
    const parent = createMockPost();
    const { session } = mockTransaction(t);
    mockClaimLookup(t, session, ['507f1f77bcf86cd799439021']);
    t.mock.method(Claim, 'deleteMany', async () => ({ deletedCount: 1 }));
    t.mock.method(Message, 'deleteMany', async () => ({ deletedCount: 0 }));
    t.mock.method(Post, 'deleteOne', async () => ({ deletedCount: 0 }));
    t.mock.method(console, 'error', () => {});
    const { req, res } = createMocks({ post: parent });
    await deletePost(req, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'Post not found');
    assert.equal(session.endSession.mock.callCount(), 1);
});

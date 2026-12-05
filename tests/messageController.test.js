const { test } = require('node:test');
const assert = require('node:assert/strict');

const userTransactions = require('../src/db/userTransactions');
const transactionSession = {};
require('node:test').beforeEach(t => {
    t.mock.method(userTransactions, 'withUserTransaction', async (id, callback) => callback(transactionSession));
    t.mock.method(userTransactions, 'lockUser', async () => {});
});
const mongoose = require('mongoose');
const Message = require('../src/models/Message');
const Claim = require('../src/models/Claim');
const Post = require('../src/models/Post');

const {
    createMessage,
    getMessagesByClaim,
    markMessageAsRead,
    deleteMessage
} = require('../src/controllers/messageControllers');

// Mock IDs
const postId = '507f1f77bcf86cd799439011';
const claimId = '507f1f77bcf86cd799439012';
const claimantId = '507f1f77bcf86cd799439013';
const ownerId = '507f1f77bcf86cd799439014';
const otherUserId = '507f1f77bcf86cd799439015';
const messageId = '507f1f77bcf86cd799439016';

const content = 'Can you describe the missing item?';

// Create mock request and response objects
function createMocks({
    userId = claimantId,
    params = { claimId, messageId },
    body = {},
    authenticated = true
} = {}) {
    const req = {
        params,
        user: authenticated ? { _id: userId } : undefined,
        body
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

// Create a mock claim
function createMockClaim() {
    return {
        _id: claimId,
        postId,
        userId: claimantId,
        status: 'pending'
    };
}

// Create a mock post
function createMockPost() {
    return {
        _id: postId,
        user: ownerId,
        status: 'found'
    };
}

// Create a mock message
function createMockMessage(readAt = null) {
    return {
        _id: messageId,
        claimId,
        senderId: claimantId,
        content,
        readAt
    };
}

// Mock claim and post lookups for non-transaction operations
function mockConversation(t) {
    t.mock.method(
        Claim,
        'findById',
        async () => createMockClaim()
    );

    t.mock.method(
        Post,
        'findById',
        async () => createMockPost()
    );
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

// Mock transaction-based message creation
function mockMessageCreation(
    t,
    session,
    claim = createMockClaim(),
    post = createMockPost()
) {
    const claimSession = t.mock.fn(
        async (receivedSession) => {
            assert.equal(receivedSession, session);
            return claim;
        }
    );

    const postSession = t.mock.fn(
        async (receivedSession) => {
            assert.equal(receivedSession, session);
            return post;
        }
    );

    const findClaim = t.mock.method(
        Claim,
        'findById',
        () => ({
            session: claimSession
        })
    );

    const findPost = t.mock.method(
        Post,
        'findById',
        () => ({
            session: postSession
        })
    );

    const updateClaim = t.mock.method(
        Claim,
        'updateOne',
        async () => ({
            acknowledged: true,
            matchedCount: 1,
            modifiedCount: 1
        })
    );

    return {
        findClaim,
        findPost,
        claimSession,
        postSession,
        updateClaim
    };
}

// CREATE MESSAGE TESTS

test('controller allows claimant to create a message', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

    const message = createMockMessage();

    const { session, startSession } = mockTransaction(t);

    const {
        findClaim,
        findPost,
        claimSession,
        postSession,
        updateClaim
    } = mockMessageCreation(t, session);

    const create = t.mock.method(
        Message,
        'create',
        async () => [message]
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, message);

    assert.equal(startSession.mock.callCount(), 1);
    assert.equal(session.withTransaction.mock.callCount(), 1);
    assert.deepEqual(userTransactions.lockUser.mock.calls[0].arguments, [claimantId, session]);

    assert.deepEqual(
        findClaim.mock.calls[0].arguments,
        [claimId]
    );

    assert.deepEqual(
        findPost.mock.calls[0].arguments,
        [postId]
    );

    assert.equal(claimSession.mock.callCount(), 1);
    assert.equal(postSession.mock.callCount(), 1);

    assert.equal(updateClaim.mock.callCount(), 1);

    assert.deepEqual(
        updateClaim.mock.calls[0].arguments,
        [
            { _id: claimId },
            { $inc: { __v: 1 } },
            { session, timestamps: false }
        ]
    );

    assert.equal(create.mock.callCount(), 1);

    assert.deepEqual(
        create.mock.calls[0].arguments,
        [
            [
                {
                    claimId,
                    senderId: claimantId,
                    content
                }
            ],
            { session }
        ]
    );

    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller allows post owner to create a message', async (t) => {
    const { req, res } = createMocks({
        userId: ownerId,
        body: { content }
    });

    const message = {
        ...createMockMessage(),
        senderId: ownerId
    };

    const { session } = mockTransaction(t);

    mockMessageCreation(t, session);

    const create = t.mock.method(
        Message,
        'create',
        async () => [message]
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.senderId, ownerId);

    assert.equal(
        create.mock.calls[0].arguments[0][0].senderId,
        ownerId
    );

    assert.deepEqual(
        create.mock.calls[0].arguments[1],
        { session }
    );

    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller trims message content before saving', async (t) => {
    const { req, res } = createMocks({
        body: { content: `   ${content}   ` }
    });

    const { session } = mockTransaction(t);

    mockMessageCreation(t, session);

    const create = t.mock.method(
        Message,
        'create',
        async () => [createMockMessage()]
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 201);

    assert.equal(
        create.mock.calls[0].arguments[0][0].content,
        content
    );

    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller prevents unauthorized users from creating messages', async (t) => {
    const { req, res } = createMocks({
        userId: otherUserId,
        body: { content }
    });

    const { session } = mockTransaction(t);

    const { updateClaim } = mockMessageCreation(t, session);

    const create = t.mock.method(
        Message,
        'create',
        async () => {}
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.message, 'Access Denied');
    assert.equal(updateClaim.mock.callCount(), 0);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller rejects unauthenticated message creation', async (t) => {
    const { req, res } = createMocks({
        authenticated: false,
        body: { content }
    });

    const { startSession } = mockTransaction(t);

    await createMessage(req, res);

    assert.equal(res.statusCode, 401);
    assert.equal(startSession.mock.callCount(), 0);
});

test('controller rejects invalid claim IDs during message creation', async (t) => {
    const { req, res } = createMocks({
        params: { claimId: 'invalid-id' },
        body: { content }
    });

    const { startSession } = mockTransaction(t);

    await createMessage(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(startSession.mock.callCount(), 0);
});

test('controller returns 404 when creating a message for a missing claim', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

    const { session } = mockTransaction(t);

    const { findPost, updateClaim } =
        mockMessageCreation(t, session, null);

    const create = t.mock.method(
        Message,
        'create',
        async () => {}
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'Claim not found');

    assert.equal(findPost.mock.callCount(), 0);
    assert.equal(updateClaim.mock.callCount(), 0);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller returns 404 when creating a message for a missing parent post', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

    const { session } = mockTransaction(t);

    const { updateClaim } = mockMessageCreation(
        t,
        session,
        createMockClaim(),
        null
    );

    const create = t.mock.method(
        Message,
        'create',
        async () => {}
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'Post not found');
    assert.equal(updateClaim.mock.callCount(), 0);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller rejects missing message content', async (t) => {
    const { req, res } = createMocks();

    const { startSession } = mockTransaction(t);

    await createMessage(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(startSession.mock.callCount(), 0);
});

test('controller rejects whitespace-only message content', async (t) => {
    const { req, res } = createMocks({
        body: { content: '   ' }
    });

    const { startSession } = mockTransaction(t);

    await createMessage(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(startSession.mock.callCount(), 0);
});

test('controller rejects non-string message content', async (t) => {
    const { req, res } = createMocks({
        body: { content: 123 }
    });

    const { startSession } = mockTransaction(t);

    await createMessage(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(startSession.mock.callCount(), 0);
});

test('controller rejects messages longer than 5000 characters', async (t) => {
    const { req, res } = createMocks({
        body: { content: 'a'.repeat(5001) }
    });

    const { startSession } = mockTransaction(t);

    await createMessage(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(startSession.mock.callCount(), 0);
});

test('controller accepts messages with exactly 5000 characters after trimming', async (t) => {
    const longContent = 'a'.repeat(5000);

    const { req, res } = createMocks({
        body: { content: ` ${longContent} ` }
    });

    const { session } = mockTransaction(t);

    mockMessageCreation(t, session);

    const create = t.mock.method(
        Message,
        'create',
        async () => [
            {
                ...createMockMessage(),
                content: longContent
            }
        ]
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 201);

    assert.equal(
        create.mock.calls[0].arguments[0][0].content.length,
        5000
    );

    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller handles message model validation errors', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

    const { session } = mockTransaction(t);

    mockMessageCreation(t, session);

    t.mock.method(console, 'error', () => {});

    t.mock.method(Message, 'create', async () => {
        const error = new Error('Invalid message');
        error.name = 'ValidationError';
        throw error;
    });

    await createMessage(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid message data');
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller does not create a message when the parent coordination write fails', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

    t.mock.method(console, 'error', () => {});

    const { session } = mockTransaction(t);

    t.mock.method(Claim, 'findById', () => ({
        session: async () => createMockClaim()
    }));

    t.mock.method(Post, 'findById', () => ({
        session: async () => createMockPost()
    }));

    const updateClaim = t.mock.method(
        Claim,
        'updateOne',
        async () => {
            throw new Error('Parent coordination write failed');
        }
    );

    const create = t.mock.method(
        Message,
        'create',
        async () => {}
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(updateClaim.mock.callCount(), 1);
    assert.equal(create.mock.callCount(), 0);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller returns 500 when the message creation session cannot start', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

    t.mock.method(console, 'error', () => {});

    const startSession = t.mock.method(
        mongoose,
        'startSession',
        async () => {
            throw new Error('Session startup failed');
        }
    );

    const findClaim = t.mock.method(
        Claim,
        'findById',
        () => {}
    );

    const create = t.mock.method(
        Message,
        'create',
        async () => {}
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(startSession.mock.callCount(), 1);
    assert.equal(findClaim.mock.callCount(), 0);
    assert.equal(create.mock.callCount(), 0);
});

test('controller does not return success when message creation fails to commit', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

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

    mockMessageCreation(t, session);

    const create = t.mock.method(
        Message,
        'create',
        async () => [createMockMessage()]
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(create.mock.callCount(), 1);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller rejects an undefined message request body', async (t) => {
    const { req, res } = createMocks();

    req.body = undefined;

    const { startSession } = mockTransaction(t);

    await createMessage(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Message must contain 1-5000 characters'
    );

    assert.equal(startSession.mock.callCount(), 0);
});

// GET MESSAGES TESTS

test('controller retrieves claim messages in chronological order', async (t) => {
    const { req, res } = createMocks();
    const messages = [createMockMessage()];

    let capturedFilter;
    let capturedSort;
    let capturedLimit;

    mockConversation(t);

    t.mock.method(Message, 'find', (filter) => {
        capturedFilter = filter;

        return {
            sort: (sortOptions) => {
                capturedSort = sortOptions;

                return {
                    limit: async (limitValue) => {
                        capturedLimit = limitValue;
                        return messages;
                    }
                };
            }
        };
    });

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, messages);
    assert.deepEqual(capturedFilter, { claimId });
    assert.deepEqual(capturedSort, { createdAt: 1 });
    assert.equal(capturedLimit, 100);
});

test('controller allows post owner to retrieve messages', async (t) => {
    const { req, res } = createMocks({
        userId: ownerId
    });

    const messages = [createMockMessage()];

    mockConversation(t);

    t.mock.method(Message, 'find', () => ({
        sort: () => ({
            limit: async () => messages
        })
    }));

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, messages);
});

test('controller returns an empty array when no messages exist', async (t) => {
    const { req, res } = createMocks();

    mockConversation(t);

    t.mock.method(Message, 'find', () => ({
        sort: () => ({
            limit: async () => []
        })
    }));

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, []);
});

test('controller prevents unauthorized users from reading conversations', async (t) => {
    const { req, res } = createMocks({
        userId: otherUserId
    });

    mockConversation(t);

    const find = t.mock.method(
        Message,
        'find',
        () => {}
    );

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(find.mock.callCount(), 0);
});

test('controller rejects unauthenticated message retrieval', async () => {
    const { req, res } = createMocks({
        authenticated: false
    });

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 401);
});

test('controller rejects invalid claim IDs during message retrieval', async () => {
    const { req, res } = createMocks({
        params: { claimId: 'invalid-id' }
    });

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 400);
});

test('controller returns 404 when retrieving messages for a missing claim', async (t) => {
    const { req, res } = createMocks();

    t.mock.method(
        Claim,
        'findById',
        async () => null
    );

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 404);
});

// MARK MESSAGE AS READ TESTS

test('controller allows recipient to mark a message as read', async (t) => {
    const { req, res } = createMocks({
        userId: ownerId
    });

    const message = createMockMessage();

    mockConversation(t);

    t.mock.method(
        Message,
        'findById',
        async () => message
    );

    const update = t.mock.method(
        Message,
        'findOneAndUpdate',
        async (filter, changes) => ({
            ...message,
            readAt: changes.$set.readAt
        })
    );

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 200);
    assert.ok(res.body.readAt instanceof Date);

    assert.deepEqual(
        update.mock.calls[0].arguments[0],
        {
            _id: messageId,
            readAt: null
        }
    );

    assert.deepEqual(
        update.mock.calls[0].arguments[2],
        {
            new: true,
            runValidators: true
        }
    );
});

test('controller preserves an existing read timestamp', async (t) => {
    const { req, res } = createMocks({
        userId: ownerId
    });

    const originalReadAt = new Date(
        '2026-11-21T12:00:00.000Z'
    );

    const message = createMockMessage(originalReadAt);

    mockConversation(t);

    t.mock.method(
        Message,
        'findById',
        async () => message
    );

    t.mock.method(
        Message,
        'findOneAndUpdate',
        async () => null
    );

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.readAt, originalReadAt);
});

test('controller prevents sender from marking their own message as read', async (t) => {
    const { req, res } = createMocks();

    mockConversation(t);

    t.mock.method(
        Message,
        'findById',
        async () => createMockMessage()
    );

    const update = t.mock.method(
        Message,
        'findOneAndUpdate',
        async () => {}
    );

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(
        res.body.message,
        'Cannot mark your own message as read'
    );

    assert.equal(update.mock.callCount(), 0);
});

test('controller prevents unauthorized users from marking messages as read', async (t) => {
    const { req, res } = createMocks({
        userId: otherUserId
    });

    mockConversation(t);

    t.mock.method(
        Message,
        'findById',
        async () => createMockMessage()
    );

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 403);
});

test('controller rejects unauthenticated read requests', async () => {
    const { req, res } = createMocks({
        authenticated: false
    });

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 401);
});

test('controller rejects invalid message IDs', async () => {
    const { req, res } = createMocks({
        params: { messageId: 'invalid-id' }
    });

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 400);
});

test('controller returns 404 when message does not exist', async (t) => {
    const { req, res } = createMocks();

    t.mock.method(
        Message,
        'findById',
        async () => null
    );

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'Message not found');
});

test('controller denies read access when associated claim is missing', async (t) => {
    const { req, res } = createMocks({
        userId: ownerId
    });

    t.mock.method(
        Message,
        'findById',
        async () => createMockMessage()
    );

    t.mock.method(
        Claim,
        'findById',
        async () => null
    );

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 403);
});

// DELETE MESSAGE TESTS

test('controller successfully deletes a message', async (t) => {
    const { req, res } = createMocks();

    req.message = createMockMessage();
    req.message.deleteOne = t.mock.fn(async () => {});

    await deleteMessage(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Message deleted');
    assert.equal(
        req.message.deleteOne.mock.callCount(),
        1
    );
});

test('controller handles message deletion errors', async (t) => {
    const { req, res } = createMocks();

    t.mock.method(console, 'error', () => {});

    req.message = createMockMessage();

    req.message.deleteOne = async () => {
        throw new Error('Database error');
    };

    await deleteMessage(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
});

// SERVER ERROR TESTS

test('controller handles database errors during message creation', async (t) => {
    const { req, res } = createMocks({
        body: { content }
    });

    t.mock.method(console, 'error', () => {});

    const { session } = mockTransaction(t);

    t.mock.method(Claim, 'findById', () => ({
        session: async () => {
            throw new Error('Database error');
        }
    }));

    const create = t.mock.method(
        Message,
        'create',
        async () => {}
    );

    await createMessage(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(create.mock.callCount(), 0);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('controller handles database errors during message retrieval', async (t) => {
    const { req, res } = createMocks();

    t.mock.method(console, 'error', () => {});

    t.mock.method(Claim, 'findById', async () => {
        throw new Error('Database error');
    });

    await getMessagesByClaim(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
});

test('controller handles database errors when marking messages as read', async (t) => {
    const { req, res } = createMocks();

    t.mock.method(console, 'error', () => {});

    t.mock.method(Message, 'findById', async () => {
        throw new Error('Database error');
    });

    await markMessageAsRead(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
});
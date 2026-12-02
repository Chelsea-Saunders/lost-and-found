const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
    updateStatus
} = require('../src/controllers/updateStatusController');

// Mock IDs
const postId = '507f1f77bcf86cd799439011';
const userId = '507f1f77bcf86cd799439012';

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

// Mock request and response objects
function createMocks(post, body) {
    const req = {
        post,
        body,
        params: { id: postId },
        user: { _id: userId, role: 'user' }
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

// STATUS UPDATE TESTS

test('controller successfully changes post status to lost', async (t) => {
    const post = createMockPost();

    post.status = 'found';
    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {
        status: 'lost'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(post.status, 'lost');
    assert.equal(post.save.mock.callCount(), 1);
    assert.equal(res.body.message, 'Status updated successfully');
    assert.deepEqual(res.body.post, post);
});

test('controller successfully changes post status to found', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {
        status: 'found'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(post.status, 'found');
    assert.equal(post.save.mock.callCount(), 1);
    assert.equal(res.body.message, 'Status updated successfully');
    assert.deepEqual(res.body.post, post);
});

test('controller successfully changes post status to returned', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {
        status: 'returned'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(post.status, 'returned');
    assert.equal(post.save.mock.callCount(), 1);
    assert.equal(res.body.message, 'Status updated successfully');
    assert.deepEqual(res.body.post, post);
});

test('controller preserves unrelated fields during a status update', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {
        status: 'returned'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(post.status, 'returned');
    assert.equal(post._id, postId);
    assert.equal(post.user, userId);
    assert.equal(post.title, 'Lost wallet');
    assert.equal(post.content, 'Black wallet lost near the library.');
    assert.equal(post.category, 'other');
    assert.equal(post.save.mock.callCount(), 1);
});

test('controller rejects an invalid status value', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {
        status: 'invalid-status'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Provide only a valid status: lost, found or returned'
    );
    assert.equal(post.status, 'lost');
    assert.equal(post.save.mock.callCount(), 0);
});

test('controller rejects an empty status update body', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {});

    await updateStatus(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Provide only a valid status: lost, found or returned'
    );
    assert.equal(post.status, 'lost');
    assert.equal(post.save.mock.callCount(), 0);
});

test('controller rejects a request without a status field', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {
        title: 'Updated wallet'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Provide only a valid status: lost, found or returned'
    );
    assert.equal(post.status, 'lost');
    assert.equal(post.title, 'Lost wallet');
    assert.equal(post.save.mock.callCount(), 0);
});

test('controller rejects additional fields during a status update', async (t) => {
    const post = createMockPost();

    post.save = t.mock.fn(async () => post);

    const { req, res } = createMocks(post, {
        status: 'returned',
        title: 'Updated wallet'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Provide only a valid status: lost, found or returned'
    );
    assert.equal(post.status, 'lost');
    assert.equal(post.title, 'Lost wallet');
    assert.equal(post.save.mock.callCount(), 0);
});

test('controller returns 400 when a status update fails validation', async (t) => {
    const post = createMockPost();

    const error = new mongoose.Error.ValidationError();

    t.mock.method(console, 'error', () => {});

    post.save = t.mock.fn(async () => {
        throw error;
    });

    const { req, res } = createMocks(post, {
        status: 'returned'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, error.message);
    assert.equal(post.save.mock.callCount(), 1);
});

test('controller returns 500 when a status update encounters a database error', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    post.save = t.mock.fn(async () => {
        throw new Error('Database error');
    });

    const { req, res } = createMocks(post, {
        status: 'returned'
    });

    await updateStatus(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(post.save.mock.callCount(), 1);
});
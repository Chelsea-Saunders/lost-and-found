const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../src/models/User');

const {
    getAllUsers,
    getUserById
} = require('../src/controllers/userControllers');

// Mock IDs
const adminId = '507f1f77bcf86cd799439011';
const userId = '507f1f77bcf86cd799439012';
const missingId = '00000000000000000000abcd';

const publicFields = 'name email role createdAt';

// Mock existing user
function createMockUser() {
    return {
        _id: userId,
        name: 'Test User',
        email: 'test@example.com',
        role: 'user',
        createdAt: new Date('2026-01-01')
    };
}

// Mock request and response
function createMocks({
    id = userId,
    requesterId = adminId,
    requesterRole = 'admin'
} = {}) {
    const req = {
        params: { id },
        user: {
            _id: requesterId,
            role: requesterRole
        }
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

// Mock chained Mongoose queries
function createMockQuery(t, result) {
    const query = {};

    query.select = t.mock.fn(() => query);
    query.sort = t.mock.fn(() => query);
    query.lean = t.mock.fn(async () => result);

    return query;
}

// GET ALL USERS TESTS

test('controller allows an admin to retrieve all users', async (t) => {
    const users = [createMockUser()];
    const query = createMockQuery(t, users);

    const find = t.mock.method(
        User,
        'find',
        () => query
    );

    const { req, res } = createMocks();

    await getAllUsers(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, users);
    assert.equal(find.mock.callCount(), 1);
    assert.equal(query.lean.mock.callCount(), 1);

    assert.deepEqual(
        query.select.mock.calls[0].arguments,
        [publicFields]
    );

    assert.deepEqual(
        query.sort.mock.calls[0].arguments,
        [{ createdAt: -1 }]
    );
});

test('controller returns an empty array when no users exist', async (t) => {
    const query = createMockQuery(t, []);

    t.mock.method(User, 'find', () => query);

    const { req, res } = createMocks();

    await getAllUsers(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, []);
});

test('controller prevents non-admin users from listing users', async (t) => {
    const find = t.mock.method(
        User,
        'find',
        () => createMockQuery(t, [])
    );

    const { req, res } = createMocks({
        requesterId: userId,
        requesterRole: 'user'
    });

    await getAllUsers(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.message, 'Admin access required');
    assert.equal(find.mock.callCount(), 0);
});

test('controller returns 500 when retrieving all users fails', async (t) => {
    t.mock.method(console, 'error', () => {});

    const query = createMockQuery(t, []);

    query.lean = t.mock.fn(async () => {
        throw new Error('Database error');
    });

    t.mock.method(User, 'find', () => query);

    const { req, res } = createMocks();

    await getAllUsers(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
});

// GET USER BY ID TESTS

test('controller allows an admin to retrieve another user', async (t) => {
    const user = createMockUser();
    const query = createMockQuery(t, user);

    const findById = t.mock.method(
        User,
        'findById',
        () => query
    );

    const { req, res } = createMocks();

    await getUserById(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, user);
    assert.equal(findById.mock.callCount(), 1);

    assert.deepEqual(
        findById.mock.calls[0].arguments,
        [userId]
    );

    assert.deepEqual(
        query.select.mock.calls[0].arguments,
        [publicFields]
    );

    assert.equal(query.lean.mock.callCount(), 1);
});

test('controller allows a user to retrieve their own information', async (t) => {
    const user = createMockUser();
    const query = createMockQuery(t, user);

    t.mock.method(User, 'findById', () => query);

    const { req, res } = createMocks({
        requesterId: userId,
        requesterRole: 'user'
    });

    await getUserById(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, user);
});

test('controller prevents users from retrieving another user', async (t) => {
    const findById = t.mock.method(
        User,
        'findById',
        () => createMockQuery(t, null)
    );

    const { req, res } = createMocks({
        requesterId: adminId,
        requesterRole: 'user'
    });

    await getUserById(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.message, 'Forbidden');
    assert.equal(findById.mock.callCount(), 0);
});

test('controller rejects malformed user IDs', async (t) => {
    const findById = t.mock.method(
        User,
        'findById',
        () => createMockQuery(t, null)
    );

    const { req, res } = createMocks({
        id: 'invalid-id'
    });

    await getUserById(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid user ID');
    assert.equal(findById.mock.callCount(), 0);
});

test('controller returns 404 when the requested user does not exist', async (t) => {
    const query = createMockQuery(t, null);

    const findById = t.mock.method(
        User,
        'findById',
        () => query
    );

    const { req, res } = createMocks({
        id: missingId
    });

    await getUserById(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'User not found');

    assert.deepEqual(
        findById.mock.calls[0].arguments,
        [missingId]
    );
});

test('controller returns 500 when retrieving a user fails', async (t) => {
    t.mock.method(console, 'error', () => {});

    const query = createMockQuery(t, null);

    query.lean = t.mock.fn(async () => {
        throw new Error('Database error');
    });

    t.mock.method(User, 'findById', () => query);

    const { req, res } = createMocks();

    await getUserById(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
});

test('controller returns 400 when retrieving a user produces a CastError', async (t) => {
    t.mock.method(console, 'error', () => {});

    const query = createMockQuery(t, null);

    query.lean = t.mock.fn(async () => {
        throw new mongoose.Error.CastError(
            'ObjectId',
            'invalid-id',
            '_id'
        );
    });

    t.mock.method(User, 'findById', () => query);

    const { req, res } = createMocks();

    await getUserById(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid user ID');
});
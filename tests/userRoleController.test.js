const { test } = require('node:test');
const assert = require('node:assert/strict');

const userTransactions = require('../src/db/userTransactions');
const transactionSession = {};
require('node:test').beforeEach(t => {
    t.mock.method(userTransactions, 'withUserTransaction', async (id, callback) => callback(transactionSession));
    t.mock.method(userTransactions, 'lockUser', async () => {});
});
const mongoose = require('mongoose');
const User = require('../src/models/User');

const {
    updateUserRole
} = require('../src/controllers/userControllers');

// Mock IDs
const adminId = '507f1f77bcf86cd799439011';
const targetUserId = '507f1f77bcf86cd799439012';

// Mock existing user
function createMockUser(role = 'user') {
    return {
        _id: targetUserId,
        name: 'Test User',
        email: 'test@example.com',
        role
    };
}

// Mock request and response objects
function createMocks({
    id = targetUserId,
    body = {},
    requesterRole = 'admin'
} = {}) {
    const req = {
        params: { id },
        body,
        user: {
            _id: adminId,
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

// ROLE MANAGEMENT TESTS

test('controller successfully promotes a user to admin', async (t) => {
    const user = createMockUser('user');

    user.save = t.mock.fn(async () => user);

    t.mock.method(console, 'info', () => {});

    const findById = t.mock.method(
        User,
        'findById',
        async () => user
    );

    const { req, res } = createMocks({
        body: { role: 'admin' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(userTransactions.withUserTransaction.mock.calls[0].arguments[0], adminId);
    assert.deepEqual(userTransactions.withUserTransaction.mock.calls[0].arguments[2], { lockAdministrators: true, requireAdmin: true });
    assert.equal(user.role, 'admin');
    assert.equal(user.save.mock.callCount(), 1);
    assert.equal(findById.mock.callCount(), 1);
    assert.equal(
        findById.mock.calls[0].arguments[0],
        targetUserId
    );

    assert.deepEqual(res.body, {
        message: 'User role updated successfully',
        user: {
            _id: targetUserId,
            name: 'Test User',
            email: 'test@example.com',
            role: 'admin'
        }
    });
});

test('controller successfully demotes an admin when another admin exists', async (t) => {
    const user = createMockUser('admin');

    user.save = t.mock.fn(async () => user);

    t.mock.method(console, 'info', () => {});

    t.mock.method(User, 'findById', async () => user);

    const countDocuments = t.mock.method(
        User,
        'countDocuments',
        async () => 2
    );

    const { req, res } = createMocks({
        body: { role: 'user' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(user.role, 'user');
    assert.equal(user.save.mock.callCount(), 1);
    assert.equal(countDocuments.mock.callCount(), 1);

    assert.deepEqual(
        countDocuments.mock.calls[0].arguments[0],
        { role: 'admin' }
    );

    assert.equal(
        res.body.message,
        'User role updated successfully'
    );
    assert.equal(res.body.user.role, 'user');
});

test('controller prevents demotion of the last admin', async (t) => {
    const user = createMockUser('admin');

    user.save = t.mock.fn(async () => user);

    t.mock.method(User, 'findById', async () => user);

    t.mock.method(
        User,
        'countDocuments',
        async () => 1
    );

    const { req, res } = createMocks({
        body: { role: 'user' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 409);
    assert.equal(
        res.body.message,
        'Cannot demote the last admin'
    );
    assert.equal(user.role, 'admin');
    assert.equal(user.save.mock.callCount(), 0);
});

test('controller prevents non-admin users from changing roles', async (t) => {
    const findById = t.mock.method(
        User,
        'findById',
        async () => null
    );

    const { req, res } = createMocks({
        requesterRole: 'user',
        body: { role: 'admin' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(
        res.body.message,
        'Admin access required'
    );
    assert.equal(findById.mock.callCount(), 0);
});

test('controller rejects an invalid user role', async (t) => {
    const findById = t.mock.method(
        User,
        'findById',
        async () => null
    );

    const { req, res } = createMocks({
        body: { role: 'manager' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Role must be user or admin'
    );
    assert.equal(findById.mock.callCount(), 0);
});

test('controller rejects an empty role update body', async (t) => {
    const findById = t.mock.method(
        User,
        'findById',
        async () => null
    );

    const { req, res } = createMocks({
        body: {}
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'Role must be user or admin'
    );
    assert.equal(findById.mock.callCount(), 0);
});

test('controller rejects a malformed user ID during role update', async (t) => {
    const findById = t.mock.method(
        User,
        'findById',
        async () => null
    );

    const { req, res } = createMocks({
        id: 'invalid-id',
        body: { role: 'admin' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid user ID');
    assert.equal(findById.mock.callCount(), 0);
});

test('controller returns 404 when the target user does not exist', async (t) => {
    const findById = t.mock.method(
        User,
        'findById',
        async () => null
    );

    const { req, res } = createMocks({
        id: '00000000000000000000abcd',
        body: { role: 'admin' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'User not found');
    assert.equal(findById.mock.callCount(), 1);
});

test('controller does not save a user when the role is unchanged', async (t) => {
    const user = createMockUser('user');

    user.save = t.mock.fn(async () => user);

    t.mock.method(User, 'findById', async () => user);

    const { req, res } = createMocks({
        body: { role: 'user' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(
        res.body.message,
        'User already has this role'
    );
    assert.equal(user.role, 'user');
    assert.equal(user.save.mock.callCount(), 0);
});

test('controller returns 500 when the user lookup fails', async (t) => {
    t.mock.method(console, 'error', () => {});

    t.mock.method(User, 'findById', async () => {
        throw new Error('Database error');
    });

    const { req, res } = createMocks({
        body: { role: 'admin' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
});

test('controller returns 500 when saving a role change fails', async (t) => {
    const user = createMockUser('user');

    t.mock.method(console, 'error', () => {});

    user.save = t.mock.fn(async () => {
        throw new Error('Database error');
    });

    t.mock.method(User, 'findById', async () => user);

    const { req, res } = createMocks({
        body: { role: 'admin' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(user.save.mock.callCount(), 1);
});

test('controller returns 500 when counting administrators fails', async (t) => {
    const user = createMockUser('admin');

    user.save = t.mock.fn(async () => user);

    t.mock.method(console, 'error', () => {});

    t.mock.method(User, 'findById', async () => user);

    t.mock.method(User, 'countDocuments', async () => {
        throw new Error('Database error');
    });

    const { req, res } = createMocks({
        body: { role: 'user' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(user.role, 'admin');
    assert.equal(user.save.mock.callCount(), 0);
});

test('controller returns 400 when a user lookup produces a CastError', async (t) => {
    t.mock.method(console, 'error', () => {});

    t.mock.method(User, 'findById', async () => {
        throw new mongoose.Error.CastError(
            'ObjectId',
            'invalid-id',
            '_id'
        );
    });

    const { req, res } = createMocks({
        body: { role: 'admin' }
    });

    await updateUserRole(req, res);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid user ID');
});

for (const body of [undefined, null, [], 'admin']) {
    test('role update rejects a missing or non-object request body: ' + JSON.stringify(body), async t => {
        const { req, res } = createMocks();
        req.body = body;
        const find = t.mock.method(User, 'findById', async () => { throw new Error('Must not query users'); });
        await updateUserRole(req, res);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.message, 'Role must be user or admin');
        assert.equal(find.mock.callCount(), 0);
    });
}

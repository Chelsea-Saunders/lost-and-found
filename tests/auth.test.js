const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    ensureAuth,
    ensureAdmin
} = require('../src/middleware/auth');

// Mock user ID
const userId = '507f1f77bcf86cd799439011';

// Mock request, response, and next function
function createMocks({
    authenticated = true,
    role = 'user',
    includeUser = true,
    includeAuthMethod = true
} = {}) {
    const req = {};

    if (includeAuthMethod) {
        req.isAuthenticated = () => authenticated;
    }

    if (includeUser) {
        req.user = {
            _id: userId,
            role
        };
    }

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

    let nextCalled = false;

    const next = () => {
        nextCalled = true;
    };

    return {
        req,
        res,
        next,
        wasNextCalled: () => nextCalled
    };
}

// AUTHENTICATION TESTS

test('ensureAuth allows an authenticated user', () => {
    const { req, res, next, wasNextCalled } = createMocks();

    ensureAuth(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

test('ensureAuth allows an authenticated admin', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        role: 'admin'
    });

    ensureAuth(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

test('ensureAuth rejects an unauthenticated request', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        authenticated: false,
        includeUser: false
    });

    ensureAuth(req, res, next);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.message, 'Not logged in');
    assert.equal(wasNextCalled(), false);
});

test('ensureAuth rejects a request without an authentication method', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        includeAuthMethod: false,
        includeUser: false
    });

    ensureAuth(req, res, next);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.message, 'Not logged in');
    assert.equal(wasNextCalled(), false);
});

// ADMINISTRATOR AUTHORIZATION TESTS

test('ensureAdmin allows an authenticated admin', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        role: 'admin'
    });

    ensureAdmin(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

test('ensureAdmin rejects an authenticated non-admin user', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        role: 'user'
    });

    ensureAdmin(req, res, next);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.message, 'Forbidden: Admins only');
    assert.equal(wasNextCalled(), false);
});

test('ensureAdmin rejects an unauthenticated request', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        authenticated: false,
        includeUser: false
    });

    ensureAdmin(req, res, next);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.message, 'Not logged in');
    assert.equal(wasNextCalled(), false);
});

test('ensureAdmin rejects a request without an authentication method', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        includeAuthMethod: false,
        includeUser: false
    });

    ensureAdmin(req, res, next);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.message, 'Not logged in');
    assert.equal(wasNextCalled(), false);
});

test('ensureAdmin rejects an authenticated request without a user', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        authenticated: true,
        includeUser: false
    });

    ensureAdmin(req, res, next);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.message, 'Forbidden: Admins only');
    assert.equal(wasNextCalled(), false);
});

test('ensureAdmin rejects an unsupported role', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        role: 'manager'
    });

    ensureAdmin(req, res, next);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.message, 'Forbidden: Admins only');
    assert.equal(wasNextCalled(), false);
});

test('ensureAdmin rejects an unauthenticated request even with an admin role', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        authenticated: false,
        role: 'admin'
    });

    ensureAdmin(req, res, next);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.message, 'Not logged in');
    assert.equal(wasNextCalled(), false);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Post = require('../src/models/Post');

// Load the actual central router.
const routes = require('../src/routes');

// Joi-based validation responds with { message: 'Validation error', errors: [...] }
function assertValidationError(response, expectedError) {
    assert.equal(response.body.message, 'Validation error');
    assert.ok(
        response.body.errors.some(err => err.includes(expectedError)),
        `Expected an error containing "${expectedError}", got: ${JSON.stringify(response.body.errors)}`
    );
}

// Mock IDs
const postId = '507f1f77bcf86cd799439011';
const userId = '507f1f77bcf86cd799439012';

// Create an isolated HTTP test application.
async function createTestApp(t, user = null) {
    const app = express();

    app.use(express.json());

    // Simulate authentication without contacting OAuth providers.
    app.use((req, res, next) => {
        req.user = user;
        req.isAuthenticated = () => Boolean(user);
        next();
    });

    // Mount the actual project router.
    app.use('/', routes);

    // Match the production application's 404 handler.
    app.use((req, res) => {
        res.status(404).json({
            message: 'Route not found'
        });
    });

    // Match the production application's error response.
    app.use((err, req, res, next) => {
        res.status(err.status || 500).json({
            error: err.message || 'Internal Server Error'
        });
    });

    const server = app.listen(0, '127.0.0.1');

    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });

    t.after(async () => {
        server.closeAllConnections();

        await new Promise(resolve => {
            server.close(resolve);
        });
    });

    const baseUrl =
        'http://127.0.0.1:' + server.address().port;

    async function request(method, route, body) {
        const response = await fetch(baseUrl + route, {
            method,
            headers: body !== undefined
                ? { 'Content-Type': 'application/json' }
                : {},
            ...(body !== undefined
                ? { body: JSON.stringify(body) }
                : {})
        });

        return {
            status: response.status,
            body: await response.json()
        };
    }

    return { request };
}

// POST ROUTE MOUNTING

test('router mounts the public GET /post route', async t => {
    const posts = [
        {
            _id: postId,
            user: userId,
            title: 'Lost wallet',
            content: 'Black wallet lost near the library.',
            category: 'other',
            status: 'lost'
        }
    ];

    const sort = t.mock.fn(async () => posts);

    const find = t.mock.method(
        Post,
        'find',
        () => ({ sort })
    );

    const { request } = await createTestApp(t);

    const response = await request('GET', '/post');

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, posts);
    assert.equal(find.mock.callCount(), 1);
    assert.equal(sort.mock.callCount(), 1);
});

test('router mounts the public GET /post/:id route', async t => {
    const post = {
        _id: postId,
        user: userId,
        title: 'Lost wallet',
        content: 'Black wallet lost near the library.',
        category: 'other',
        status: 'lost'
    };

    const findById = t.mock.method(
        Post,
        'findById',
        async () => post
    );

    const { request } = await createTestApp(t);

    const response = await request(
        'GET',
        `/post/${postId}`
    );

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, post);

    assert.equal(findById.mock.callCount(), 1);

    assert.equal(
        findById.mock.calls[0].arguments[0],
        postId
    );
});

// NESTED CLAIM ROUTE MOUNTING

test('router mounts GET /post/:id/claims', async t => {
    const { request } = await createTestApp(t);

    const response = await request(
        'GET',
        `/post/${postId}/claims`
    );

    assert.equal(response.status, 401);
    assert.equal(response.body.message, 'Not logged in');
});

// CLAIM ROUTE MOUNTING

test('router mounts GET /claims', async t => {
    const { request } = await createTestApp(t);

    const response = await request('GET', '/claims');

    assert.equal(response.status, 401);
    assert.equal(response.body.message, 'Not logged in');
});

// MESSAGE ROUTE MOUNTING

test('router mounts GET /messages/claim/:claimId', async t => {
    const { request } = await createTestApp(t);

    const response = await request(
        'GET',
        '/messages/claim/507f1f77bcf86cd799439013'
    );

    assert.equal(response.status, 401);
    assert.equal(response.body.message, 'Not logged in');
});

// ADMIN ROUTE MOUNTING

test('router mounts GET /admin/users', async t => {
    const { request } = await createTestApp(t);

    const response = await request(
        'GET',
        '/admin/users'
    );

    assert.equal(response.status, 401);
    assert.equal(response.body.message, 'Not logged in');
});

// USER ROUTE MOUNTING

test('router mounts GET /users', async t => {
    const { request } = await createTestApp(t);

    const response = await request('GET', '/users');

    assert.equal(response.status, 401);
    assert.equal(response.body.message, 'Not logged in');
});

// AUTH ROUTE MOUNTING

test('router mounts GET /auth/me', async t => {
    const { request } = await createTestApp(t);

    const response = await request('GET', '/auth/me');

    assert.equal(response.status, 401);

    assert.equal(
        response.body.message,
        'Not authenticated'
    );
});

test('router mounts GET /auth/failure', async t => {
    const { request } = await createTestApp(t);

    const response = await request(
        'GET',
        '/auth/failure'
    );

    assert.equal(response.status, 401);

    assert.equal(
        response.body.message,
        'OAuth authentication failed'
    );
});

// UNKNOWN ROUTE TEST

test('test application returns 404 for an unknown route', async t => {
    const { request } = await createTestApp(t);

    const response = await request(
        'GET',
        '/nonexistent-test-route'
    );

    assert.equal(response.status, 404);

    assert.equal(
        response.body.message,
        'Route not found'
    );
});


// AUTHENTICATION AND AUTHORIZATION TESTS

const User = require('../src/models/User');

const otherUserId = '507f1f77bcf86cd799439014';

const regularUser = {
    _id: userId,
    id: userId,
    name: 'Test User',
    email: 'user@example.com',
    role: 'user'
};

const adminUser = {
    _id: otherUserId,
    id: otherUserId,
    name: 'Test Administrator',
    email: 'admin@example.com',
    role: 'admin'
};

// SIGNED-OUT REQUESTS

for (const [label, method, route, body] of [
    [
        'create a post',
        'POST',
        '/post',
        {
            title: 'Lost wallet',
            content: 'Black wallet lost near the library.',
            category: 'other',
            status: 'lost'
        }
    ],
    [
        'update a post',
        'PUT',
        `/post/${postId}`,
        { title: 'Updated wallet' }
    ],
    [
        'delete a post',
        'DELETE',
        `/post/${postId}`,
        undefined
    ],
    [
        'update post status',
        'PATCH',
        `/post/${postId}/status`,
        { status: 'returned' }
    ],
    [
        'create a claim',
        'POST',
        `/post/${postId}/claims`,
        { proof: 'This wallet belongs to me.' }
    ],
    [
        'create a message',
        'POST',
        '/messages/claim/507f1f77bcf86cd799439013',
        { content: 'Can you describe the wallet?' }
    ]
]) {
    test(`signed-out user cannot ${label}`, async t => {
        const { request } = await createTestApp(t);

        const response = await request(
            method,
            route,
            body
        );

        assert.equal(response.status, 401);

        assert.equal(
            response.body.message,
            'Not logged in'
        );
    });
}

// ADMINISTRATOR RESTRICTIONS

for (const [label, method, route, body] of [
    [
        'access administrator user list',
        'GET',
        '/admin/users',
        undefined
    ],
    [
        'access all claims',
        'GET',
        '/claims',
        undefined
    ],
    [
        'change another user role',
        'PATCH',
        `/users/${otherUserId}/role`,
        { role: 'admin' }
    ],
    [
        'change a role through the administrator route',
        'PATCH',
        `/admin/users/${otherUserId}/role`,
        { role: 'admin' }
    ]
]) {
    test(`regular user cannot ${label}`, async t => {
        const { request } = await createTestApp(
            t,
            regularUser
        );

        const response = await request(
            method,
            route,
            body
        );

        assert.equal(response.status, 403);

        assert.equal(
            response.body.message,
            'Forbidden: Admins only'
        );
    });
}

// POST OWNERSHIP RESTRICTIONS

for (const [label, method, route, body] of [
    [
        'update another user post',
        'PUT',
        `/post/${postId}`,
        { title: 'Unauthorized update' }
    ],
    [
        'delete another user post',
        'DELETE',
        `/post/${postId}`,
        undefined
    ],
    [
        'update another user post status',
        'PATCH',
        `/post/${postId}/status`,
        { status: 'returned' }
    ]
]) {
    test(`nonowner cannot ${label}`, async t => {
        const post = {
            _id: postId,
            user: otherUserId,
            title: 'Lost wallet',
            content: 'Black wallet lost near the library.',
            category: 'other',
            status: 'lost',
            save: t.mock.fn(async () => {}),
            deleteOne: t.mock.fn(async () => {})
        };

        const findById = t.mock.method(
            Post,
            'findById',
            async () => post
        );

        const { request } = await createTestApp(
            t,
            regularUser
        );

        const response = await request(
            method,
            route,
            body
        );

        assert.equal(response.status, 403);

        assert.equal(
            response.body.message,
            'Forbidden: This is not your post.'
        );

        assert.equal(findById.mock.callCount(), 1);
        assert.equal(post.save.mock.callCount(), 0);
        assert.equal(post.deleteOne.mock.callCount(), 0);
    });
}

// SUCCESSFUL ADMINISTRATOR ACCESS

test('administrator can access the administrator user list', async t => {
    const users = [
        {
            _id: userId,
            name: regularUser.name,
            email: regularUser.email,
            role: 'user'
        },
        {
            _id: otherUserId,
            name: adminUser.name,
            email: adminUser.email,
            role: 'admin'
        }
    ];

    const query = {
        select: t.mock.fn(() => query),
        sort: t.mock.fn(() => query),
        lean: t.mock.fn(async () => users)
    };

    const find = t.mock.method(
        User,
        'find',
        () => query
    );

    const { request } = await createTestApp(
        t,
        adminUser
    );

    const response = await request(
        'GET',
        '/admin/users'
    );

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, users);
    assert.equal(find.mock.callCount(), 1);

    assert.equal(
        query.select.mock.calls[0].arguments[0],
        'name email role createdAt'
    );
});

// SUCCESSFUL AUTHENTICATED PROFILE ACCESS

test('authenticated user can access GET /auth/me', async t => {
    const { request } = await createTestApp(
        t,
        regularUser
    );

    const response = await request(
        'GET',
        '/auth/me'
    );

    assert.equal(response.status, 200);
    assert.equal(response.body.message, 'Authenticated');

    assert.deepEqual(response.body.user, {
        id: userId,
        displayName: regularUser.name,
        email: regularUser.email,
        role: 'user'
    });
});


// ROUTE VALIDATION TESTS

const claimId = '507f1f77bcf86cd799439013';
const missingPostId = '00000000000000000000abcd';

// POST CREATION VALIDATION

for (const [label, body, expectedMessage] of [
    [
        'missing title',
        {
            content: 'Black wallet lost near the library.',
            category: 'other',
            status: 'lost'
        },
        '"title" is required'
    ],
    [
        'invalid category',
        {
            title: 'Lost wallet',
            content: 'Black wallet lost near the library.',
            category: 'invalid-category',
            status: 'lost'
        },
        '"category" must be one of'
    ],
    [
        'returned status',
        {
            title: 'Lost wallet',
            content: 'Black wallet lost near the library.',
            category: 'other',
            status: 'returned'
        },
        '"status" must be one of [lost, found]'
    ]
]) {
    test(`POST /post rejects ${label}`, async t => {
        const create = t.mock.method(
            Post,
            'create',
            async () => {
                throw new Error('Unexpected database write');
            }
        );

        const { request } = await createTestApp(
            t,
            regularUser
        );

        const response = await request(
            'POST',
            '/post',
            body
        );

        assert.equal(response.status, 400);
        assertValidationError(response, expectedMessage);
        assert.equal(create.mock.callCount(), 0);
    });
}

// POST ID VALIDATION

test('PUT /post/:id rejects a malformed post ID', async t => {
    const findById = t.mock.method(
        Post,
        'findById',
        async () => null
    );

    const { request } = await createTestApp(
        t,
        regularUser
    );

    const response = await request(
        'PUT',
        '/post/invalid-id',
        { title: 'Updated wallet' }
    );

    assert.equal(response.status, 400);
    assert.equal(response.body.message, 'Invalid id');
    assert.equal(findById.mock.callCount(), 0);
});

test('PUT /post/:id returns 404 for a missing post', async t => {
    const findById = t.mock.method(
        Post,
        'findById',
        async () => null
    );

    const { request } = await createTestApp(
        t,
        regularUser
    );

    const response = await request(
        'PUT',
        `/post/${missingPostId}`,
        { title: 'Updated wallet' }
    );

    assert.equal(response.status, 404);
    assert.equal(response.body.message, 'Post not found');
    assert.equal(findById.mock.callCount(), 1);

    assert.equal(
        findById.mock.calls[0].arguments[0],
        missingPostId
    );
});

// HELPER FOR OWNED POSTS

function mockOwnedPost(t) {
    const post = {
        _id: postId,
        user: userId,
        title: 'Lost wallet',
        content: 'Black wallet lost near the library.',
        category: 'other',
        status: 'lost'
    };

    post.save = t.mock.fn(async () => post);

    t.mock.method(
        Post,
        'findById',
        async () => post
    );

    return post;
}

// POST UPDATE VALIDATION

for (const [label, body, expectedMessage] of [
    [
        'empty body',
        {},
        '"value" must have at least 1 key'
    ],
    [
        'unsupported field',
        { unknownField: 'invalid' },
        '"unknownField" is not allowed'
    ],
    [
        'invalid category',
        { category: 'invalid-category' },
        '"category" must be one of'
    ],
    [
        'invalid status',
        { status: 'invalid-status' },
        '"status" must be one of [lost, found, returned]'
    ]
]) {
    test(`PUT /post/:id rejects ${label}`, async t => {
        const post = mockOwnedPost(t);

        const { request } = await createTestApp(
            t,
            regularUser
        );

        const response = await request(
            'PUT',
            `/post/${postId}`,
            body
        );

        assert.equal(response.status, 400);
        assertValidationError(response, expectedMessage);
        assert.equal(post.save.mock.callCount(), 0);

        assert.equal(post.title, 'Lost wallet');
        assert.equal(post.category, 'other');
        assert.equal(post.status, 'lost');
    });
}

// SUCCESSFUL CATEGORY-ONLY UPDATE

test('PUT /post/:id accepts a category-only update', async t => {
    const post = mockOwnedPost(t);

    const { request } = await createTestApp(
        t,
        regularUser
    );

    const response = await request(
        'PUT',
        `/post/${postId}`,
        { category: 'clothing' }
    );

    assert.equal(response.status, 200);
    assert.equal(response.body.category, 'clothing');
    assert.equal(response.body.title, 'Lost wallet');
    assert.equal(response.body.status, 'lost');
    assert.equal(post.save.mock.callCount(), 1);
});

// POST STATUS VALIDATION

test('PATCH /post/:id/status rejects additional fields', async t => {
    const post = mockOwnedPost(t);

    const { request } = await createTestApp(
        t,
        regularUser
    );

    const response = await request(
        'PATCH',
        `/post/${postId}/status`,
        {
            status: 'returned',
            title: 'Unexpected title update'
        }
    );

    assert.equal(response.status, 400);

    assertValidationError(response, '"title" is not allowed');

    assert.equal(post.save.mock.callCount(), 0);
    assert.equal(post.status, 'lost');
    assert.equal(post.title, 'Lost wallet');
});

test('PATCH /post/:id/status accepts a valid status', async t => {
    const post = mockOwnedPost(t);

    const { request } = await createTestApp(
        t,
        regularUser
    );

    const response = await request(
        'PATCH',
        `/post/${postId}/status`,
        { status: 'returned' }
    );

    assert.equal(response.status, 200);

    assert.equal(
        response.body.message,
        'Status updated successfully'
    );

    assert.equal(response.body.post.status, 'returned');
    assert.equal(response.body.post.title, 'Lost wallet');
    assert.equal(post.save.mock.callCount(), 1);
});

// CLAIM VALIDATION

const Claim = require('../src/models/Claim');

for (const [label, method, route, body] of [
    [
        'claim creation with short proof',
        'POST',
        `/post/${postId}/claims`,
        { proof: 'short' }
    ],
    [
        'claim update with short proof',
        'PUT',
        `/claims/${claimId}`,
        { proof: 'short' }
    ],
    [
        'claim update with invalid status',
        'PATCH',
        `/claims/${claimId}/status`,
        { status: 'invalid-status' }
    ]
]) {
    test(`router rejects ${label}`, async t => {
        const findPost = t.mock.method(
            Post,
            'findById',
            async () => null
        );

        const findClaim = t.mock.method(
            Claim,
            'findById',
            async () => null
        );

        const createClaim = t.mock.method(
            Claim,
            'create',
            async () => {
                throw new Error('Unexpected database write');
            }
        );

        const { request } = await createTestApp(
            t,
            regularUser
        );

        const response = await request(
            method,
            route,
            body
        );

        assert.equal(response.status, 400);
        assert.equal(findPost.mock.callCount(), 0);
        assert.equal(findClaim.mock.callCount(), 0);
        assert.equal(createClaim.mock.callCount(), 0);
    });
}

// MESSAGE VALIDATION

const Message = require('../src/models/Message');

for (const [label, body] of [
    [
        'empty content',
        { content: '' }
    ],
    [
        'content longer than 5000 characters',
        { content: 'a'.repeat(5001) }
    ]
]) {
    test(`POST /messages/claim/:claimId rejects ${label}`, async t => {
        const findClaim = t.mock.method(
            Claim,
            'findById',
            async () => null
        );

        const createMessage = t.mock.method(
            Message,
            'create',
            async () => {
                throw new Error('Unexpected database write');
            }
        );

        const { request } = await createTestApp(
            t,
            regularUser
        );

        const response = await request(
            'POST',
            `/messages/claim/${claimId}`,
            body
        );

        assert.equal(response.status, 400);
        assert.equal(findClaim.mock.callCount(), 0);
        assert.equal(createMessage.mock.callCount(), 0);
    });
}

// ADMINISTRATOR ROLE VALIDATION

for (const [label, route, body, expectedMessage] of [
    [
        'invalid role',
        `/admin/users/${userId}/role`,
        { role: 'manager' },
        'Role must be user or admin'
    ],
    [
        'malformed user ID',
        '/admin/users/invalid-id/role',
        { role: 'admin' },
        'Invalid id'
    ]
]) {
    test(`administrator role route rejects ${label}`, async t => {
        const findUser = t.mock.method(
            User,
            'findById',
            async () => null
        );

        const { request } = await createTestApp(
            t,
            adminUser
        );

        const response = await request(
            'PATCH',
            route,
            body
        );

        assert.equal(response.status, 400);
        assert.equal(response.body.message, expectedMessage);
        assert.equal(findUser.mock.callCount(), 0);
    });
}

// MALFORMED JSON VALIDATION

test('Express rejects malformed JSON before reaching the controller', async t => {
    const create = t.mock.method(
        Post,
        'create',
        async () => {
            throw new Error('Unexpected database write');
        }
    );

    const app = express();

    app.use(express.json());

    app.use((req, res, next) => {
        req.user = regularUser;
        req.isAuthenticated = () => true;
        next();
    });

    app.use('/', routes);

    app.use((err, req, res, next) => {
        res.status(err.status || 500).json({
            error: err.message || 'Internal Server Error'
        });
    });

    const server = app.listen(0, '127.0.0.1');

    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });

    t.after(async () => {
        server.closeAllConnections();

        await new Promise(resolve => {
            server.close(resolve);
        });
    });

    const response = await fetch(
        'http://127.0.0.1:' + server.address().port + '/post',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: '{"title":'
        }
    );

    assert.equal(response.status, 400);

    const body = await response.json();

    assert.equal(typeof body.error, 'string');
    assert.equal(create.mock.callCount(), 0);
});

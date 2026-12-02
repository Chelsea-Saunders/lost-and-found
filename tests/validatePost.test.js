const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    validateCreatePost,
    validateUpdatePost
} = require('../src/middleware/validatePost');

// Mock request, response, and next function
function createMocks(body) {
    const req = { body };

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

// CREATE POST VALIDATION TESTS

test('middleware accepts a valid lost post', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Lost wallet',
        content: 'Black wallet lost near the library.',
        category: 'other',
        status: 'lost'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

test('middleware accepts a valid found post', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Found ring',
        content: 'Silver ring found near campus.',
        category: 'jewelry',
        status: 'found'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

test('middleware rejects a missing post title', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        content: 'Black wallet lost near the library.',
        category: 'other',
        status: 'lost'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Title and content are required');
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects missing post content', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Lost wallet',
        category: 'other',
        status: 'lost'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Title and content are required');
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects a whitespace-only post title', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: '   ',
        content: 'Black wallet lost near the library.',
        category: 'other',
        status: 'lost'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Title and content are required');
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects an invalid post category', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Lost wallet',
        content: 'Black wallet lost near the library.',
        category: 'invalid-category',
        status: 'lost'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid category');
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects returned status during post creation', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Returned wallet',
        content: 'Wallet returned to its owner.',
        category: 'other',
        status: 'returned'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Status must be lost or found');
    assert.equal(wasNextCalled(), false);
});

test('middleware accepts a post without optional fields', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Lost wallet',
        content: 'Black wallet lost near the library.'
    });

    validateCreatePost(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

// UPDATE POST VALIDATION TESTS

test('middleware accepts a valid post update', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Updated wallet',
        content: 'Wallet last seen near campus.',
        category: 'other',
        status: 'found'
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

test('middleware accepts a category-only update', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        category: 'clothing'
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});

test('middleware rejects an empty update body', () => {
    const { req, res, next, wasNextCalled } = createMocks({});

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'At least one field must be provided'
    );
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects a missing update body', () => {
    const { req, res, next, wasNextCalled } = createMocks(undefined);

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'At least one field must be provided'
    );
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects an array update body', () => {
    const { req, res, next, wasNextCalled } = createMocks([
        { title: 'Updated wallet' }
    ]);

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(
        res.body.message,
        'At least one field must be provided'
    );
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects unsupported update fields', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: 'Updated wallet',
        unknownField: 'invalid'
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid update fields');
    assert.deepEqual(res.body.fields, ['unknownField']);
    assert.equal(wasNextCalled(), false);
});

test('middleware prevents users from changing post ownership', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        user: '507f1f77bcf86cd799439013'
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid update fields');
    assert.deepEqual(res.body.fields, ['user']);
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects an empty updated title', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        title: '   '
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Title cannot be empty');
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects empty updated content', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        content: '   '
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Content cannot be empty');
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects an invalid updated category', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        category: 'invalid-category'
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid category');
    assert.equal(wasNextCalled(), false);
});

test('middleware rejects an invalid updated status', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        status: 'invalid-status'
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Invalid status');
    assert.equal(wasNextCalled(), false);
});

test('middleware accepts returned status during an update', () => {
    const { req, res, next, wasNextCalled } = createMocks({
        status: 'returned'
    });

    validateUpdatePost(req, res, next);

    assert.equal(res.statusCode, 200);
    assert.equal(wasNextCalled(), true);
});
const { test } = require('node:test');
const assert = require('node:assert/strict');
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
        async () => newPost
    );

    await createPost(req, res);

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, newPost);
    assert.equal(create.mock.callCount(), 1);

    assert.deepEqual(create.mock.calls[0].arguments[0], {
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
        async () => newPost
    );

    await createPost(req, res);

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, newPost);
    assert.equal(create.mock.callCount(), 1);

    assert.deepEqual(create.mock.calls[0].arguments[0], {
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
        async (data) => ({
            _id: postId,
            ...data
        })
    );

    await createPost(req, res);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.user, userId);

    assert.equal(
        create.mock.calls[0].arguments[0].user,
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
    const claimIds = ['aaa111', 'bbb222'];

    post.deleteOne = t.mock.fn(async () => {});

    t.mock.method(Claim, 'find', () => ({
        select: async () => claimIds.map(id => ({ _id: id }))
    }));
    const deleteMessages = t.mock.method(Message, 'deleteMany', async () => {});
    const deleteClaims = t.mock.method(Claim, 'deleteMany', async () => {});

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Post deleted');

    // messages were removed for exactly this post's claims
    assert.deepEqual(
        deleteMessages.mock.calls[0].arguments[0],
        { claimId: { $in: claimIds } }
    );
    // claims were removed for this post
    assert.deepEqual(
        deleteClaims.mock.calls[0].arguments[0],
        { postId: post._id }
    );
    assert.equal(post.deleteOne.mock.callCount(), 1);
});

test('controller deletes a post that has no claims', async (t) => {
    const post = createMockPost();

    post.deleteOne = t.mock.fn(async () => {});

    t.mock.method(Claim, 'find', () => ({ select: async () => [] }));
    t.mock.method(Message, 'deleteMany', async () => {});
    t.mock.method(Claim, 'deleteMany', async () => {});

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.message, 'Post deleted');
    assert.equal(post.deleteOne.mock.callCount(), 1);
});

test('controller keeps the post when deleting its related records fails', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    post.deleteOne = t.mock.fn(async () => {});

    t.mock.method(Claim, 'find', () => ({ select: async () => [] }));
    t.mock.method(Message, 'deleteMany', async () => {
        throw new Error('Database error');
    });

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    // the post must NOT be deleted if cleanup failed
    assert.equal(post.deleteOne.mock.callCount(), 0);
});

test('controller returns 500 when post deletion encounters a database error', async (t) => {
    const post = createMockPost();

    t.mock.method(console, 'error', () => {});

    post.deleteOne = t.mock.fn(async () => {
        throw new Error('Database error');
    });

    t.mock.method(Claim, 'find', () => ({ select: async () => [] }));
    t.mock.method(Message, 'deleteMany', async () => {});
    t.mock.method(Claim, 'deleteMany', async () => {});

    const { req, res } = createMocks({ post });

    await deletePost(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
    assert.equal(post.deleteOne.mock.callCount(), 1);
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
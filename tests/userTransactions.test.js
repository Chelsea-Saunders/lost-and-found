const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Post = require('../src/models/Post');
const Item = require('../src/models/Item');
const Claim = require('../src/models/Claim');
const Message = require('../src/models/Message');
const transactions = require('../src/db/userTransactions');
const { createPost } = require('../src/controllers/postControllers');
const { updateUserRole, deleteMyAccount } = require('../src/controllers/userControllers');

const firstId = '507f1f77bcf86cd799439012';
const secondId = '507f1f77bcf86cd799439013';
const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    clearCookie() { return this; },
});

test('user coordination writes use the caller session and leave timestamps unchanged', async t => {
    const session = {};
    const update = t.mock.method(User, 'updateOne', async () => ({ matchedCount: 1 }));
    await transactions.lockUser(firstId, session);
    assert.deepEqual(update.mock.calls[0].arguments, [
        { _id: firstId }, { $inc: { __v: 1 } }, { session, timestamps: false },
    ]);
});

test('a deleted user cannot create a new reference', async t => {
    t.mock.method(User, 'updateOne', async () => ({ matchedCount: 0 }));
    await assert.rejects(transactions.lockUser(firstId, {}), { status: 401 });
});

test('a demoted requester cannot perform an administrator mutation', async t => {
    const update = t.mock.method(User, 'updateOne', async () => ({ matchedCount: 0 }));
    await assert.rejects(transactions.lockUser(firstId, {}, { requireAdmin: true }), { status: 403 });
    assert.equal(update.mock.calls[0].arguments[0].role, 'admin');
});

test('administrator coordination and user locks run again on every transaction attempt', async t => {
    const events = [];
    const session = {
        async withTransaction(callback) { await callback(); return callback(); },
        endSession: t.mock.fn(async () => {}),
    };
    t.mock.method(mongoose, 'startSession', async () => session);
    const admins = t.mock.method(User, 'updateMany', async () => { events.push('admins'); });
    t.mock.method(User, 'updateOne', async () => { events.push('user'); return { matchedCount: 1 }; });
    const result = await transactions.withUserTransaction(firstId, async received => {
        assert.equal(received, session);
        events.push('callback');
        return 'committed';
    }, { lockAdministrators: true });
    assert.equal(result, 'committed');
    assert.deepEqual(events, ['admins', 'user', 'callback', 'admins', 'user', 'callback']);
    assert.deepEqual(admins.mock.calls[0].arguments, [
        { role: 'admin' }, { $inc: { __v: 1 } }, { session, timestamps: false },
    ]);
    assert.equal(session.endSession.mock.callCount(), 1);
});

test('transactions clean up their session after callback or commit failure', async t => {
    for (const commitFailure of [false, true]) {
        const session = {
            async withTransaction(callback) {
                await callback();
                throw new Error('Commit failed');
            },
            endSession: t.mock.fn(async () => {}),
        };
        t.mock.method(mongoose, 'startSession', async () => session);
        t.mock.method(User, 'updateOne', async () => ({ matchedCount: 1 }));
        await assert.rejects(transactions.withUserTransaction(firstId, async () => {
            if (!commitFailure) throw new Error('Callback failed');
        }));
        assert.equal(session.endSession.mock.callCount(), 1);
    }
});

// Isolated backend: writes to the same user/admin records wait for the owning
// transaction. MongoDB provides that coordination (and conflict retries) in
// production. This lets controller interleavings be tested without live writes.
function coordinatedBackend(t, records) {
    let queue = Promise.resolve();
    async function coordinate(session) {
        if (session.release) return;
        const previous = queue;
        queue = new Promise(resolve => { session.release = resolve; });
        await previous;
    }
    t.mock.method(mongoose, 'startSession', async () => ({
        async withTransaction(callback) {
            try { return await callback(); }
            finally { if (this.release) this.release(); }
        },
        async endSession() {},
    }));
    t.mock.method(User, 'updateMany', async (filter, update, { session }) => {
        await coordinate(session);
    });
    t.mock.method(User, 'updateOne', async (filter, update, { session }) => {
        await coordinate(session);
        const user = records.get(String(filter._id));
        return { matchedCount: user && (!filter.role || user.role === filter.role) ? 1 : 0 };
    });
    t.mock.method(User, 'countDocuments', async () => [...records.values()].filter(user => user.role === 'admin').length);
    t.mock.method(User, 'findById', id => {
        const stored = records.get(String(id));
        const user = stored ? { ...stored, async save() { records.set(String(id), { ...this }); } } : null;
        const promise = Promise.resolve(user);
        promise.select = () => ({ lean: async () => user });
        return promise;
    });
    t.mock.method(User, 'findByIdAndDelete', async id => {
        const user = records.get(String(id));
        records.delete(String(id));
        return user;
    });
    t.mock.method(console, 'info', () => {});
    t.mock.method(console, 'error', () => {});
}

test('overlapping demotions preserve one administrator', async t => {
    const records = new Map([
        [firstId, { _id: firstId, name: 'First', role: 'admin' }],
        [secondId, { _id: secondId, name: 'Second', role: 'admin' }],
    ]);
    coordinatedBackend(t, records);
    const responses = [response(), response()];
    await Promise.all([secondId, firstId].map((id, index) => updateUserRole({
        user: { _id: firstId, role: 'admin' }, params: { id }, body: { role: 'user' },
    }, responses[index])));
    assert.deepEqual(responses.map(res => res.statusCode), [200, 409]);
    assert.equal([...records.values()].filter(user => user.role === 'admin').length, 1);
});

for (const deleteFirst of [false, true]) {
    test('account deletion and reference creation coordinate: delete first = ' + deleteFirst, async t => {
        const records = new Map([[firstId, { _id: firstId, name: 'Owner', role: 'user' }]]);
        coordinatedBackend(t, records);
        let post = null;
        t.mock.method(Post, 'exists', async () => post);
        for (const Model of [Item, Claim, Message]) t.mock.method(Model, 'exists', async () => null);
        const create = t.mock.method(Post, 'create', async ([fields]) => { post = { _id: secondId, ...fields }; return [post]; });
        const user = { _id: firstId, role: 'user' };
        const createResponse = response();
        const deleteResponse = response();
        const createRequest = () => createPost({ user, body: { title: 'Found keys', content: 'Keys near the desk' } }, createResponse);
        const deleteRequest = () => deleteMyAccount({ user, logout(done) { done(); }, session: { destroy(done) { done(); } } }, deleteResponse);
        await Promise.all(deleteFirst ? [deleteRequest(), createRequest()] : [createRequest(), deleteRequest()]);
        if (deleteFirst) {
            assert.equal(deleteResponse.statusCode, 200);
            assert.equal(createResponse.statusCode, 401);
            assert.equal(create.mock.callCount(), 0);
            assert.equal(post, null);
            assert.equal(records.has(firstId), false);
        } else {
            assert.equal(createResponse.statusCode, 201);
            assert.equal(deleteResponse.statusCode, 409);
            assert.equal(records.has(firstId), true);
            assert(post);
        }
    });
}

for (const demoteFirst of [true, false]) {
    test('administrator account deletion and role demotion cannot remove both administrators: demote first = ' + demoteFirst, async t => {
        const records = new Map([
            [firstId, { _id: firstId, name: 'First', role: 'admin' }],
            [secondId, { _id: secondId, name: 'Second', role: 'admin' }],
        ]);
        coordinatedBackend(t, records);
        for (const Model of [Post, Item, Claim, Message]) t.mock.method(Model, 'exists', async () => null);
        const user = { _id: firstId, role: 'admin' };
        const roleResponse = response();
        const deleteResponse = response();
        const demote = () => updateUserRole({ user, params: { id: secondId }, body: { role: 'user' } }, roleResponse);
        const remove = () => deleteMyAccount({ user, logout(done) { done(); }, session: { destroy(done) { done(); } } }, deleteResponse);
        await Promise.all(demoteFirst ? [demote(), remove()] : [remove(), demote()]);
        assert.equal([...records.values()].filter(user => user.role === 'admin').length, 1);
        assert.equal(demoteFirst ? roleResponse.statusCode : deleteResponse.statusCode, 200);
        assert.equal(demoteFirst ? deleteResponse.statusCode : roleResponse.statusCode, demoteFirst ? 409 : 403);
    });
}

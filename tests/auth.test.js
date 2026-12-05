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
// Exercise the real Passport configuration and auth router with in-memory
// sessions and provider responses. No credentials, provider calls, or DB writes.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const express = require('express');
const session = require('express-session');
const { Passport } = require('passport');
const { errorHandler } = require('../src/middleware/errorHandler');

function oauthFixture() {
    const passport = new Passport();
    const records = [];
    const database = {
        async findOne(filter) {
            return records.find(user => Object.entries(filter).every(([key, value]) => user[key] === value)) || null;
        },
        async findById(id) { return records.find(user => user.id === id) || null; },
        async create(fields) {
            if (fields.email && records.some(user => user.email === fields.email.toLowerCase())) {
                throw Object.assign(new Error('Duplicate email'), { code: 11000, keyPattern: { email: 1 } });
            }
            const id = String(records.length + 1);
            const user = { ...fields, id, _id: id, role: 'user' };
            if (user.email) user.email = user.email.toLowerCase();
            records.push(user);
            return user;
        },
    };
    const env = {
        NODE_ENV: 'test',
        GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret',
        GOOGLE_CALLBACK_URL: '/auth/google/callback',
        GITHUB_CLIENT_ID: 'test-client', GITHUB_CLIENT_SECRET: 'test-secret',
        GITHUB_CALLBACK_URL: '/auth/github/callback',
    };
    function load(relative, overrides) {
        const filename = path.join(__dirname, '..', relative);
        const requireLocal = createRequire(filename);
        const module = { exports: {} };
        vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
            module, process: { env }, console,
            require(name) { return Object.hasOwn(overrides, name) ? overrides[name] : requireLocal(name); },
        }, { filename });
        return module.exports;
    }
    load('src/config/passport.js', { passport, '../models/User': database });
    const router = load('src/routes/authRoutes.js', { '../config/passport': passport });
    const verify = (provider, profile) => new Promise((resolve, reject) => {
        passport._strategy(provider)._verify('test-token', 'test-refresh', profile, (error, user) => error ? reject(error) : resolve(user));
    });
    return { passport, records, router, verify };
}

async function oauthApp(t, options = {}) {
    const fixture = oauthFixture();
    const store = new session.MemoryStore();
    const app = express();
    app.use(session({ secret: 'isolated-oauth-test-secret', resave: false, saveUninitialized: false, store }));
    app.use(fixture.passport.initialize());
    app.use(fixture.passport.session());
    if (options.logoutFailure) app.use((req, res, next) => {
        if (req.method === 'POST' && req.path === '/auth/logout') req.logout = done => done(new Error('Logout failed'));
        next();
    });
    if (options.destroyFailure) app.use((req, res, next) => {
        if (req.method === 'POST' && req.path === '/auth/logout') {
            const logout = req.logout.bind(req);
            req.logout = done => logout(error => {
                // Passport regenerates the session during logout. Inject the
                // failure into the new session used by the actual route.
                if (!error) req.session.destroy = callback => callback(new Error('Session deletion failed'));
                done(error);
            });
        }
        next();
    });
    app.use('/auth', fixture.router);
    app.get('/protected', ensureAuth, (req, res) => res.json({ id: req.user.id }));
    app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(async () => {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        store.clear(() => {});
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const request = (route, cookie, method = 'GET') => fetch(origin + route, {
        method, redirect: 'manual', headers: cookie ? { Cookie: cookie } : {},
    });
    async function begin(provider) {
        const response = await request('/auth/' + provider);
        assert.equal(response.status, 302);
        const state = new URL(response.headers.get('location')).searchParams.get('state');
        assert(state);
        return { state, cookie: response.headers.get('set-cookie').split(';')[0] };
    }
    async function login(provider) {
        const strategy = fixture.passport._strategy(provider);
        strategy._oauth2.getOAuthAccessToken = (code, params, done) => done(null, 'test-token', 'test-refresh', {});
        strategy.userProfile = (token, done) => done(null, { id: provider + '-id', displayName: 'Test account' });
        const start = await begin(provider);
        const response = await request('/auth/' + provider + '/callback?code=test-code&state=' + encodeURIComponent(start.state), start.cookie);
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('location'), '/auth/me');
        return response.headers.get('set-cookie').split(';')[0];
    }
    return { ...fixture, request, begin, login };
}

for (const provider of ['google', 'github']) {
    test(provider + ' OAuth creates accounts without emails and reuses existing provider accounts', async () => {
        const fixture = oauthFixture();
        for (const [index, emails] of [undefined, [], [{ value: null }]].entries()) {
            const user = await fixture.verify(provider, { id: 'missing-' + index, displayName: 'Test account', emails });
            assert.equal(Object.hasOwn(user, 'email'), false);
        }
        const profile = { id: 'with-email', displayName: 'Test account', emails: [{ value: 'user@example.com' }] };
        const user = await fixture.verify(provider, profile);
        assert.equal(user.email, 'user@example.com');
        assert.equal(await fixture.verify(provider, profile), user);
        assert.equal(fixture.records.length, 4);
    });

    for (const invalidState of [undefined, 'wrong-state']) {
        test(provider + ' rejects missing or mismatched OAuth state', async t => {
            const fixture = await oauthApp(t);
            const exchange = t.mock.method(fixture.passport._strategy(provider)._oauth2, 'getOAuthAccessToken', () => { throw new Error('Must reject before token exchange'); });
            const start = await fixture.begin(provider);
            const response = await fixture.request('/auth/' + provider + '/callback?code=test-code' + (invalidState ? '&state=' + invalidState : ''), start.cookie);
            assert.equal(response.status, 302);
            assert.equal(response.headers.get('location'), '/auth/failure');
            assert.equal(exchange.mock.callCount(), 0);
            assert.equal(fixture.records.length, 0);
            assert.equal((await fixture.request('/protected', start.cookie)).status, 401);
        });
    }

    test(provider + ' login establishes a session and logout revokes protected access', async t => {
        const fixture = await oauthApp(t);
        const cookie = await fixture.login(provider);
        const me = await fixture.request('/auth/me', cookie);
        assert.equal(me.status, 200);
        assert.equal((await me.json()).message, 'Authenticated');
        assert.equal((await fixture.request('/protected', cookie)).status, 200);
        const logout = await fixture.request('/auth/logout', cookie, 'POST');
        assert.equal(logout.status, 200);
        assert.match(logout.headers.get('set-cookie'), /connect.sid=;/);
        assert.equal((await fixture.request('/auth/me', cookie)).status, 401);
        assert.equal((await fixture.request('/protected', cookie)).status, 401);
        assert.equal((await fixture.request('/auth/logout', cookie, 'POST')).status, 401);
    });
}

for (const first of ['google', 'github']) {
    test(first + ' email cannot silently link to the other provider', async () => {
        const fixture = oauthFixture();
        const profile = { id: 'first-id', displayName: 'Test account', emails: [{ value: 'same@example.com' }] };
        const existing = await fixture.verify(first, profile);
        const second = first === 'google' ? 'github' : 'google';
        await assert.rejects(fixture.verify(second, { ...profile, id: 'second-id' }), {
            status: 409,
            message: 'This email is already registered. Sign in with the provider you used originally.',
        });
        assert.equal(fixture.records.length, 1);
        assert.equal(existing[second + 'Id'], undefined);
    });
}

for (const failure of ['logoutFailure', 'destroyFailure']) {
    test('logout reports ' + failure + ' without returning success', async t => {
        t.mock.method(console, 'error', () => {});
        const fixture = await oauthApp(t, { [failure]: true });
        const cookie = await fixture.login('google');
        const response = await fixture.request('/auth/logout', cookie, 'POST');
        assert.equal(response.status, 500);
        assert.deepEqual(await response.json(), { message: 'Server error' });
    });
}

for (const provider of ['google', 'github']) {
    test(provider + ' state cannot be used from another browser session', async t => {
        const fixture = await oauthApp(t);
        const exchange = t.mock.method(fixture.passport._strategy(provider)._oauth2, 'getOAuthAccessToken', () => { throw new Error('Unexpected token exchange'); });
        const start = await fixture.begin(provider);
        const response = await fixture.request('/auth/' + provider + '/callback?code=test-code&state=' + encodeURIComponent(start.state));
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('location'), '/auth/failure');
        assert.equal(exchange.mock.callCount(), 0);
    });
}

test('OAuth email conflicts return HTTP 409 without linking or authenticating the second provider', async t => {
    t.mock.method(console, 'error', () => {});
    const fixture = await oauthApp(t);
    await fixture.verify('google', { id: 'original-google', displayName: 'Original account', emails: [{ value: 'same@example.com' }] });
    const strategy = fixture.passport._strategy('github');
    strategy._oauth2.getOAuthAccessToken = (code, params, done) => done(null, 'test-token', 'test-refresh', {});
    strategy.userProfile = (token, done) => done(null, { id: 'new-github', displayName: 'Second account', emails: [{ value: 'same@example.com' }] });
    const start = await fixture.begin('github');
    const response = await fixture.request('/auth/github/callback?code=test-code&state=' + encodeURIComponent(start.state), start.cookie);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { message: 'This email is already registered. Sign in with the provider you used originally.' });
    assert.equal(fixture.records.length, 1);
    assert.equal(fixture.records[0].githubId, undefined);
    assert.equal((await fixture.request('/protected', start.cookie)).status, 401);
});

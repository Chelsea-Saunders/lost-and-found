
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Load the actual server startup code.
const serverSource = fs.readFileSync(
    path.join(__dirname, '../server.js'),
    'utf8'
);

// Execute server.js in an isolated environment.
function createServerMocks(t, {
    port,
    connectionError,
    connectionPromise
} = {}) {
    const events = [];

    const config = t.mock.fn();

    const connectDB = t.mock.fn(() => {
        events.push('connectDB');

        if (connectionPromise) {
            return connectionPromise;
        }

        if (connectionError) {
            return Promise.reject(connectionError);
        }

        return Promise.resolve();
    });

    const listen = t.mock.fn((port, callback) => {
        events.push('listen');
        callback();
    });

    const exit = t.mock.fn(code => {
        events.push(`exit:${code}`);
    });

    const log = t.mock.fn();
    const error = t.mock.fn();

    const env = {};

    if (port !== undefined) {
        env.PORT = port;
    }

    const modelPaths = [
        './src/models/User',
        './src/models/Item',
        './src/models/Claim',
        './src/models/Message'
    ];

    const context = {
        require(moduleName) {
            if (moduleName === 'dotenv') {
                return { config };
            }

            if (moduleName === './app') {
                return { listen };
            }

            if (moduleName === './src/db/mongoose') {
                return connectDB;
            }

            if (modelPaths.includes(moduleName)) {
                return {};
            }

            throw new Error(
                `Unexpected module: ${moduleName}`
            );
        },

        process: {
            env,
            exit
        },

        console: {
            log,
            error
        }
    };

    function start() {
        vm.runInNewContext(
            serverSource,
            context,
            { filename: 'server.js' }
        );
    }

    async function waitForStartup() {
        await new Promise(resolve => setImmediate(resolve));
    }

    return {
        start,
        waitForStartup,
        events,
        config,
        connectDB,
        listen,
        exit,
        log,
        error
    };
}

// DEFAULT PORT TEST

test('server uses port 3000 when PORT is not configured', async t => {
    const mocks = createServerMocks(t);

    mocks.start();
    await mocks.waitForStartup();

    assert.equal(mocks.listen.mock.callCount(), 1);

    assert.equal(
        mocks.listen.mock.calls[0].arguments[0],
        3000
    );

    assert.equal(mocks.exit.mock.callCount(), 0);
});

// CUSTOM PORT TEST

test('server uses the configured PORT environment variable', async t => {
    const mocks = createServerMocks(t, {
        port: '8080'
    });

    mocks.start();
    await mocks.waitForStartup();

    assert.equal(mocks.listen.mock.callCount(), 1);

    assert.equal(
        mocks.listen.mock.calls[0].arguments[0],
        '8080'
    );

    assert.equal(mocks.exit.mock.callCount(), 0);
});

// SUCCESSFUL STARTUP TEST

test('server starts listening after a successful database connection', async t => {
    const mocks = createServerMocks(t);

    mocks.start();
    await mocks.waitForStartup();

    assert.equal(mocks.config.mock.callCount(), 1);
    assert.equal(mocks.connectDB.mock.callCount(), 1);
    assert.equal(mocks.listen.mock.callCount(), 1);

    assert.deepEqual(mocks.events, [
        'connectDB',
        'listen'
    ]);

    assert.equal(mocks.error.mock.callCount(), 0);
    assert.equal(mocks.exit.mock.callCount(), 0);

    assert.equal(
        mocks.log.mock.calls[0].arguments[0],
        'Connected to MongoDB and listening on port 3000.'
    );
});

// PENDING DATABASE CONNECTION TEST

test('server waits for the database connection before listening', async t => {
    let resolveConnection;

    const connectionPromise = new Promise(resolve => {
        resolveConnection = resolve;
    });

    const mocks = createServerMocks(t, {
        connectionPromise
    });

    mocks.start();
    await mocks.waitForStartup();

    assert.equal(mocks.connectDB.mock.callCount(), 1);
    assert.equal(mocks.listen.mock.callCount(), 0);

    resolveConnection();

    await mocks.waitForStartup();

    assert.equal(mocks.listen.mock.callCount(), 1);

    assert.deepEqual(mocks.events, [
        'connectDB',
        'listen'
    ]);
});

// FAILED DATABASE CONNECTION TEST

test('server logs a database connection failure and exits with code 1', async t => {
    const connectionError = new Error(
        'Database connection failed'
    );

    const mocks = createServerMocks(t, {
        connectionError
    });

    mocks.start();
    await mocks.waitForStartup();

    assert.equal(mocks.error.mock.callCount(), 1);

    const errorArguments = mocks.error.mock.calls[0].arguments;

    assert.equal(errorArguments.length, 2);
    assert.equal(errorArguments[0], 'Mongoose connection error:');
    assert.equal(errorArguments[1], connectionError);

    assert.equal(mocks.exit.mock.callCount(), 1);

    assert.equal(
        mocks.exit.mock.calls[0].arguments[0],
        1
    );
});

// FAILED STARTUP LISTENER TEST

test('server does not start listening when the database connection fails', async t => {
    const mocks = createServerMocks(t, {
        connectionError: new Error('Database unavailable')
    });

    mocks.start();
    await mocks.waitForStartup();

    assert.equal(mocks.connectDB.mock.callCount(), 1);
    assert.equal(mocks.listen.mock.callCount(), 0);
    assert.equal(mocks.log.mock.callCount(), 0);

    assert.deepEqual(mocks.events, [
        'connectDB',
        'exit:1'
    ]);
});

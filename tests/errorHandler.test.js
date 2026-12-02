const { test } = require("node:test");
const assert = require("node:assert/strict");

const { errorHandler } = require("../src/middleware/errorHandler");

// A fake "res" that remembers what the handler sent
function createRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}

test("error handler hides internal details on a 500", (t) => {
  // keep the terminal clean: the handler calls console.error
  t.mock.method(console, "error", () => {});

  const res = createRes();
  errorHandler(new Error("database password is abc123"), {}, res, () => {});

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { message: "Server error" });
});

test("error handler returns a friendly message for malformed JSON", (t) => {
  t.mock.method(console, "error", () => {});

  const err = Object.assign(new SyntaxError("Unexpected token }"), {
    status: 400,
  });
  const res = createRes();
  errorHandler(err, {}, res, () => {});

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { message: "Invalid JSON in request body" });
});

test("error handler keeps the message for other 4xx errors", (t) => {
  t.mock.method(console, "error", () => {});

  const err = Object.assign(new Error("request entity too large"), {
    status: 413,
  });
  const res = createRes();
  errorHandler(err, {}, res, () => {});

  assert.equal(res.statusCode, 413);
  assert.deepEqual(res.body, { message: "request entity too large" });
});

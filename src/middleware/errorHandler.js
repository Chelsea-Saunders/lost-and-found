function errorHandler(err, req, res, next) {
  console.error(err.stack);

  const status = err.status || 500;

  const message =
    status >= 500
      ? "Server error"
      : status === 400
        ? "Invalid JSON in request body"
        : err.message;

  res.status(status).json({ message });
}

module.exports = { errorHandler };

function validateRequest(schema) {
  return (req, res, next) => {
    const { error, value } = schema
      .required()
      .validate(req.body, { abortEarly: false });
    if (error) {
      return res.status(400).json({
        message: "Validation error",
        errors: error.details.map((d) => d.message),
      });
    }
    req.body = value;
    next();
  };
}

module.exports = { validateRequest };

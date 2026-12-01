const { validateRequest } = require("./validateRequest");

const {
  createPostSchema,
  updatePostSchema,
  postStatusSchema,
} = require("../validators/postSchemas");

const { postSearchSchema } = require("../validators/postSearchSchema");

const validateCreatePost = validateRequest(createPostSchema);
const validateUpdatePost = validateRequest(updatePostSchema);
const validatePostStatus = validateRequest(postStatusSchema);

function validateSearchPosts(req, res, next) {
  const { error, value } = postSearchSchema.validate(req.query, {
    abortEarly: false,
  });

  if (error) {
    return res.status(400).json({
      message: "Validation error",
      errors: error.details.map((d) => d.message),
    });
  }

  req.searchFilters = value;
  next();
}

module.exports = {
  validateCreatePost,
  validateUpdatePost,
  validatePostStatus,
  validateSearchPosts,
};

const Joi = require("joi");

const categories = ["jewelry", "household", "pet", "clothing", "other"];

const createPostSchema = Joi.object({
  title: Joi.string().trim().min(1).required(),
  content: Joi.string().trim().min(1).required(),
  category: Joi.string().valid(...categories),
  status: Joi.string().valid("lost", "found"),
});

const updatePostSchema = Joi.object({
  title: Joi.string().trim().min(1),
  content: Joi.string().trim().min(1),
  category: Joi.string().valid(...categories),
  status: Joi.string().valid("lost", "found", "returned"),
}).min(1);

const postStatusSchema = Joi.object({
  status: Joi.string().valid("lost", "found", "returned").required(),
});

module.exports = {
  createPostSchema,
  updatePostSchema,
  postStatusSchema,
};

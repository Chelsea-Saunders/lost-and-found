const { postSearchSchema } = require('../validators/postSearchSchema');

const validCategories = [
    'jewelry',
    'household',
    'pet',
    'clothing',
    'other'
];

const validStatuses = ['lost', 'found', 'returned'];

function validateCreatePost(req, res, next) {
    const { title, content, category, status } = req.body;

    if (
        typeof title !== 'string' ||
        !title.trim() ||
        typeof content !== 'string' ||
        !content.trim()
    ) {
        return res.status(400).json({
            message: 'Title and content are required'
        });
    }

    if (
        category !== undefined && 
        !validCategories.includes(category)
    ) {
        return res.status(400).json({
            message: 'Invalid category'
        });
    }

    if (
        status !== undefined &&
        !['lost', 'found'].includes(status)
    ) {
        return res.status(400).json({
            message: 'Status must be lost or found'
        });
    }
    next();
}

function validateUpdatePost(req, res, next) {

    if (
        !req.body ||
        typeof req.body !== 'object' || 
        Array.isArray(req.body) ||
        Object.keys(req.body).length === 0
    ) {
        return res.status(400).json({
            message: 'At least one field must be provided'
        });
    }

    const { title, content, category, status } = req.body;

    // reject unsupported fields
    const allowedFields = [
        'title',
        'content',
        'category',
        'status'
    ];

    const invalidFields = Object.keys(req.body).filter(
        field => !allowedFields.includes(field)
    );

    if (invalidFields.length > 0) {
        return res.status(400).json({
            message: 'Invalid update fileds',
            fields: invalidFields
        });
    }

    // validate title
    if(
        title !== undefined && 
        (typeof title !== 'string' || !title.trim())
    ) {
        return res.status(400).json({
            message: 'Title cannot be empty'
        });
    }

    // validate content
    if(
        content !== undefined &&
        (typeof content !== 'string' || !content.trim())
    ) {
        return res.status(400).json({
            message: 'Content cannot be empty'
        });
    }

    // validate category
    if (
        category !== undefined && 
        !validCategories.includes(category)
    ) {
        return res.status(400).json({
            message: 'Invalid category'
        });
    }

    // validate status
    if (
        status !== undefined &&
        !validStatuses.includes(status)
    ) {
        return res.status(400).json({
            message: 'Invalid status'
        });
    }

    next();
}

function validateSearchPosts(req, res, next) {
    const { error, value } = postSearchSchema.validate(
        req.query,
        { abortEarly: false }
    );

    if (error) {
        return res.status(400).json({
            message: 'Validation error',
            errors: error.details.map((d) => d.message)
        });
    }

    req.searchFilters = value;
    next();
}

module.exports = {
    validateCreatePost,
    validateUpdatePost,
    validateSearchPosts
};
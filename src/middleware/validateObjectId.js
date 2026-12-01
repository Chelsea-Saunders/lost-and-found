const mongoose = require("mongoose");

function validateObjectId(paramName = "id") {
  return (req, res, next) => {
    const id = req.params[paramName];

    if (!mongoose.isObjectIdOrHexString(id)) {
      return res.status(400).json({
        message: `Invalid ${paramName}`,
      });
    }

    next();
  };
}

module.exports = { validateObjectId };

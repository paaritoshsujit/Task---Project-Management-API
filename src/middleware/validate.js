const AppError = require('../lib/AppError');

// source defaults to 'body' (the common case: register/login/create/update
// payloads). For 'query', the parsed result is NOT written back to
// req.query — Express 5 exposes req.query as a getter with no setter, so
// `req.query = result.data` silently no-ops instead of throwing. Validated
// query params land on req.validatedQuery instead.
function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      const message = result.error.issues.map((issue) => issue.message).join(', ');
      return next(new AppError(message, 400));
    }

    if (source === 'query') {
      req.validatedQuery = result.data;
    } else {
      req[source] = result.data;
    }
    next();
  };
}

module.exports = validate;

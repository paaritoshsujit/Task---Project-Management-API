function notFoundHandler(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// Express identifies error-handling middleware by its 4-argument signature —
// this must stay (err, req, res, next), even though `next` is unused.
function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || 500;

  if (!err.statusCode) {
    console.error(err);
  }

  res.status(statusCode).json({
    error: err.statusCode ? err.message : 'Internal server error',
  });
}

module.exports = { notFoundHandler, errorHandler };

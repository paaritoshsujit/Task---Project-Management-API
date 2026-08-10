const express = require('express');
const cookieParser = require('cookie-parser');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.use(express.json());
app.use(cookieParser());

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/auth', require('./routes/auth'));

// Resource routes (users, projects, tasks, comments) get mounted here
// as each one is built.

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;

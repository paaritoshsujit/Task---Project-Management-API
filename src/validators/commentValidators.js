const { z } = require('zod');

const createCommentSchema = z.object({
  body: z.string().min(1, 'Comment cannot be empty'),
});

const listCommentsQuerySchema = z.object({
  page: z.coerce.number().int('Page must be an integer').positive('Page must be positive').default(1),
  limit: z.coerce
    .number()
    .int('Limit must be an integer')
    .positive('Limit must be positive')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
});

module.exports = { createCommentSchema, listCommentsQuerySchema };

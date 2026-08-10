const { z } = require('zod');

const createProjectSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  description: z.string().optional(),
});

const updateProjectSchema = z.object({
  name: z.string().min(1, 'Name cannot be empty').optional(),
  description: z.string().optional(),
});

const listProjectsQuerySchema = z.object({
  page: z.coerce.number().int('Page must be an integer').positive('Page must be positive').default(1),
  limit: z.coerce
    .number()
    .int('Limit must be an integer')
    .positive('Limit must be positive')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
  filter: z.enum(['all', 'owned']).default('all'),
});

module.exports = { createProjectSchema, updateProjectSchema, listProjectsQuerySchema };

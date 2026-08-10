const { z } = require('zod');

const updateMeSchema = z.object({
  name: z.string().min(1, 'Name cannot be empty').optional(),
  email: z.email('Must be a valid email').optional(),
});

module.exports = { updateMeSchema };

const { z } = require('zod');

// EDITOR/VIEWER only — deliberately no OWNER here. Ownership is set once at
// project creation and isn't reassignable through these endpoints; letting
// an invite or role change hand out OWNER would create ambiguity about who
// the "real" owner is (see the guard in the controller against touching
// Project.ownerId's own membership row).
const addMemberSchema = z.object({
  email: z.email('Must be a valid email'),
  role: z.enum(['EDITOR', 'VIEWER']),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(['EDITOR', 'VIEWER']),
});

module.exports = { addMemberSchema, updateMemberRoleSchema };

// Higher number = more privilege. Lets `requireProjectRole('EDITOR')` also
// allow an OWNER through, instead of every route needing an exact-match role.
const ROLE_RANK = {
  VIEWER: 1,
  EDITOR: 2,
  OWNER: 3,
};

function hasMinRole(role, minRole) {
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

module.exports = { ROLE_RANK, hasMinRole };

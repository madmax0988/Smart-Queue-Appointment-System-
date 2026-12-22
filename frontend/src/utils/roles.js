const HOME = { CUSTOMER: '/dashboard', STAFF: '/staff', ADMIN: '/admin' };
const ALLOWED_PREFIXES = {
  CUSTOMER: ['/dashboard', '/book', '/queue'],
  STAFF: ['/staff'],
  ADMIN: ['/admin', '/staff'],
};

export function roleHome(role) {
  return HOME[role] || '/';
}

/**
 * Where to send a user after login: the page they originally asked for if their
 * role may open it, otherwise their own home. Prevents e.g. a staff member
 * bouncing off a customer-only page they were sent back to.
 */
export function postLoginPath(role, from) {
  const path = from?.pathname;
  if (path && (ALLOWED_PREFIXES[role] || []).some((p) => path === p || path.startsWith(p + '/'))) {
    return path + (from.search || '');
  }
  return roleHome(role);
}

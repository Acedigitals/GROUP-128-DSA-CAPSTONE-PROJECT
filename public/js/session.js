const SESSION_KEY = 'event-ticketing-session';

export function getSession() {
  const stored = localStorage.getItem(SESSION_KEY);
  if (!stored) return null;
  try {
    const session = JSON.parse(stored);
    if (typeof session.token !== 'string' || typeof session.user?.id !== 'string') {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function getSessionUser() {
  return getSession()?.user ?? null;
}

export function saveSession(session) {
  if (typeof session?.token !== 'string' || !session.user
    || typeof session.user.id !== 'string' || typeof session.user.role !== 'string') {
    throw new TypeError('A valid authenticated session is required');
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    token: session.token,
    user: { id: session.user.id, email: session.user.email, role: session.user.role }
  }));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

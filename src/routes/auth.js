import { requireUser } from '../http/guards.js';

export function registerAuthRoutes(router, authService, tokenSecret) {
  router.post('/api/auth/signup', async (_request, context) => authService.signup(context.body));
  router.post('/api/auth/login', async (_request, context) => authService.login(context.body));
  router.get('/api/auth/me', async (request) => {
    const user = requireUser(request, tokenSecret);
    return authService.me(user.id);
  });
}

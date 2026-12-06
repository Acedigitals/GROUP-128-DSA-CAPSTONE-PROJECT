import { requireRole } from '../http/guards.js';

export function registerCheckinRoutes(router, checkinService, tokenSecret) {
  router.post('/api/checkin', async (request, context) => {
    requireRole('staff')(request, tokenSecret);
    return checkinService.checkIn(context.body);
  });
}

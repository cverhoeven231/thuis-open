import type { FastifyInstance } from 'fastify';
import { ServiceError } from '../errors';
import { calibrationSchema } from '../vacuum/store';
import type { RouteContext } from './context';

export function vacuumRoutes(app: FastifyInstance, { home }: RouteContext): void {
  /** Where the robot's map lies on the plan, with what automatic matching would do. */
  app.get('/api/vacuum/map', async () => home.vacuumMapStatus());

  /** Stores a calibration set by hand. */
  app.put('/api/vacuum/map', async (request, reply) => {
    const parsed = calibrationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid calibration' });
    try {
      await home.setVacuumCalibration({ ...parsed.data, auto: false, updatedAt: new Date().toISOString() });
    } catch (error) {
      if (error instanceof ServiceError) return reply.code(400).send({ error: error.message });
      throw error;
    }
    return home.vacuumMapStatus();
  });

  /** Back to placing the map automatically. */
  app.delete('/api/vacuum/map', async (_request, reply) => {
    try {
      await home.setVacuumCalibration(null);
    } catch (error) {
      if (error instanceof ServiceError) return reply.code(400).send({ error: error.message });
      throw error;
    }
    return home.vacuumMapStatus();
  });
}

import { authenticateOptional } from '../../shared/middlewares/authenticateOptional.js';
import { Router } from 'express';
import { validate } from '../../shared/middlewares/validate.js';
import { authenticate } from '../../shared/middlewares/authenticate.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import * as controller from './heritage.controller.js';
import { reviewHeritageSchema, createHeritageSchema, updateHeritageSchema, heritageParamsSchema, listHeritageQuerySchema, villageHeritageParamsSchema } from './heritage.schemas.js';

export const villageHeritageRouter = Router({ mergeParams: true });
export const heritageRouter = Router();

villageHeritageRouter.post('/', authenticate, requireRole('EDITOR', 'REVIEWER', 'ADMIN'),
  validate({ params: villageHeritageParamsSchema, body: createHeritageSchema }), controller.create);
heritageRouter.patch('/:id', authenticate, requireRole('EDITOR', 'REVIEWER', 'ADMIN'),
  validate({ params: heritageParamsSchema, body: updateHeritageSchema }), controller.update);
heritageRouter.delete('/:id', authenticate, requireRole('ADMIN'),
  validate({ params: heritageParamsSchema }), controller.remove);

villageHeritageRouter.get(
  '/',
  authenticateOptional,
  validate({ params: villageHeritageParamsSchema, query: listHeritageQuerySchema }),
  controller.list,
);

heritageRouter.get('/:id', authenticateOptional, validate({ params: heritageParamsSchema }), controller.getById);

heritageRouter.post('/:id/verify', authenticate, requireRole('REVIEWER', 'ADMIN'),
  validate({ params: heritageParamsSchema, body: reviewHeritageSchema }), controller.verify);

heritageRouter.post('/:id/reject', authenticate, requireRole('REVIEWER', 'ADMIN'),
  validate({ params: heritageParamsSchema, body: reviewHeritageSchema }), controller.reject);

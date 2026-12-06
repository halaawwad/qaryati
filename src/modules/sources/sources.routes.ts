import { authenticateOptional } from '../../shared/middlewares/authenticateOptional.js';
import { Router } from 'express';
import { authenticate } from '../../shared/middlewares/authenticate.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { validate } from '../../shared/middlewares/validate.js';
import * as controller from './sources.controller.js';
import { createSourceSchema, deleteSourceSchema, listSourcesQuerySchema, reviewSourceSchema, sourceParamsSchema, updateSourceSchema } from './sources.schemas.js';

export const sourcesRouter = Router();

sourcesRouter.post('/:id/verify', authenticate, requireRole('REVIEWER', 'ADMIN'),
  validate({ params: sourceParamsSchema, body: reviewSourceSchema }), controller.verify);
sourcesRouter.post('/:id/reject', authenticate, requireRole('REVIEWER', 'ADMIN'),
  validate({ params: sourceParamsSchema, body: reviewSourceSchema }), controller.reject);

sourcesRouter.post('/', authenticate, requireRole('EDITOR', 'REVIEWER', 'ADMIN'),
  validate({ body: createSourceSchema }), controller.create);

sourcesRouter.patch('/:id', authenticate, requireRole('EDITOR', 'REVIEWER', 'ADMIN'),
  validate({ params: sourceParamsSchema, body: updateSourceSchema }), controller.update);

sourcesRouter.delete('/:id', authenticate, requireRole('ADMIN'),
  validate({ params: sourceParamsSchema, body: deleteSourceSchema }), controller.softDelete);

sourcesRouter.get('/', authenticateOptional, validate({ query: listSourcesQuerySchema }), controller.list);
sourcesRouter.get('/:id', authenticateOptional, validate({ params: sourceParamsSchema }), controller.getById);

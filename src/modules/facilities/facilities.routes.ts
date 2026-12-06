import { authenticateOptional } from '../../shared/middlewares/authenticateOptional.js';
import { Router } from 'express';
import { authenticate } from '../../shared/middlewares/authenticate.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { validate } from '../../shared/middlewares/validate.js';
import * as controller from './facilities.controller.js';
import { reviewFacilitySchema, createFacilitySchema, updateFacilitySchema, facilitiesParamsSchema, listFacilitiesQuerySchema, villageFacilitiesParamsSchema } from './facilities.schemas.js';

export const villageFacilitiesRouter = Router({ mergeParams: true });
export const facilitiesRouter = Router();

villageFacilitiesRouter.post(
  '/',
  authenticate,
  requireRole('EDITOR', 'REVIEWER', 'ADMIN'),
  validate({ params: villageFacilitiesParamsSchema, body: createFacilitySchema }),
  controller.create,
);

villageFacilitiesRouter.get(
  '/',
  authenticateOptional,
  validate({ params: villageFacilitiesParamsSchema, query: listFacilitiesQuerySchema }),
  controller.list,
);

facilitiesRouter.get('/:id', authenticateOptional, validate({ params: facilitiesParamsSchema }), controller.getById);
facilitiesRouter.patch('/:id', authenticate, requireRole('EDITOR', 'REVIEWER', 'ADMIN'),
  validate({ params: facilitiesParamsSchema, body: updateFacilitySchema }), controller.update);
facilitiesRouter.delete('/:id', authenticate, requireRole('ADMIN'),
  validate({ params: facilitiesParamsSchema }), controller.remove);

facilitiesRouter.post('/:id/verify', authenticate, requireRole('REVIEWER', 'ADMIN'),
  validate({ params: facilitiesParamsSchema, body: reviewFacilitySchema }), controller.verify);

facilitiesRouter.post('/:id/reject', authenticate, requireRole('REVIEWER', 'ADMIN'),
  validate({ params: facilitiesParamsSchema, body: reviewFacilitySchema }), controller.reject);

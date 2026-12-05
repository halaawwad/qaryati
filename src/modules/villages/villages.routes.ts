
import { authenticateOptional } from '../../shared/middlewares/authenticateOptional.js';
import { Role } from '@prisma/client';
import { Router } from 'express';

import { authenticate } from '../../shared/middlewares/authenticate.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { validate } from '../../shared/middlewares/validate.js';

import * as relations from './village-relations.controller.js';
import * as controller from './villages.controller.js';
import { statistics } from './village-statistics.controller.js';
import { coverage } from './village-coverage.controller.js';

import {
  applyGeoEnrichmentSchema,
  createNearbyPlaceBodySchema,
  createVillageBodySchema,
  createVillageNameBodySchema,
  listVillagesQuerySchema,
  nearbyRelationParamsSchema,
  nearbyVillagesQuerySchema,
  updateVillageBodySchema,
  updateVillageNameBodySchema,
  villageDetailsParamsSchema,
  villageGeoParamsSchema,
  villageIdParamsSchema,
  villageNameParamsSchema,
  villageVersionBodySchema,
} from './villages.schemas.js';

const EDITORS = [Role.EDITOR, Role.REVIEWER, Role.ADMIN];
const REVIEWERS = [Role.REVIEWER, Role.ADMIN];

export const villagesRouter = Router();

villagesRouter.get('/:id/statistics', validate({ params: villageIdParamsSchema }), statistics);
villagesRouter.get('/:id/coverage', validate({ params: villageIdParamsSchema }), coverage);

// ============================================================
// GEO INTEGRATION - ADMIN / REVIEWER
// ============================================================

villagesRouter.get(
  '/:id/geo-candidates',
  authenticate,
  requireRole(...REVIEWERS),
  validate({ params: villageGeoParamsSchema }),
  controller.geoCandidates,
);

villagesRouter.post(
  '/:id/geo-enrichment',
  authenticate,
  requireRole(...REVIEWERS),
  validate({
    params: villageGeoParamsSchema,
    body: applyGeoEnrichmentSchema,
  }),
  controller.applyGeoEnrichment,
);

// ============================================================
// PUBLIC VILLAGE ENDPOINTS
// ============================================================

villagesRouter.get(
  '/',
  authenticateOptional,
  validate({ query: listVillagesQuerySchema }),
  controller.list,
);

villagesRouter.get(
  '/:idOrSlug',
  authenticateOptional,
  validate({ params: villageDetailsParamsSchema }),
  controller.getByIdOrSlug,
);

villagesRouter.get(
  '/:idOrSlug/nearby',
  validate({
    params: villageDetailsParamsSchema,
    query: nearbyVillagesQuerySchema,
  }),
  controller.listNearby,
);

// ============================================================
// VILLAGE CRUD
// ============================================================

villagesRouter.post(
  '/',
  authenticate,
  requireRole(...EDITORS),
  validate({ body: createVillageBodySchema }),
  controller.create,
);

villagesRouter.patch(
  '/:id',
  authenticate,
  requireRole(...EDITORS),
  validate({
    params: villageIdParamsSchema,
    body: updateVillageBodySchema,
  }),
  controller.update,
);

villagesRouter.delete(
  '/:id',
  authenticate,
  requireRole(Role.ADMIN),
  validate({ params: villageIdParamsSchema }),
  controller.remove,
);

// ============================================================
// VILLAGE VERIFICATION
// ============================================================

villagesRouter.post(
  '/:id/verify',
  authenticate,
  requireRole(...REVIEWERS),
  validate({
    params: villageIdParamsSchema,
    body: villageVersionBodySchema,
  }),
  controller.verify,
);

villagesRouter.post(
  '/:id/reject',
  authenticate,
  requireRole(...REVIEWERS),
  validate({
    params: villageIdParamsSchema,
    body: villageVersionBodySchema,
  }),
  controller.reject,
);

// ============================================================
// VILLAGE NAMES
// ============================================================

villagesRouter.post(
  '/:id/names',
  authenticate,
  requireRole(...EDITORS),
  validate({
    params: villageIdParamsSchema,
    body: createVillageNameBodySchema,
  }),
  relations.addName,
);

villagesRouter.patch(
  '/:id/names/:nameId',
  authenticate,
  requireRole(...EDITORS),
  validate({
    params: villageNameParamsSchema,
    body: updateVillageNameBodySchema,
  }),
  relations.updateName,
);

villagesRouter.post(
  '/:id/names/:nameId/verify',
  authenticate,
  requireRole(...REVIEWERS),
  validate({
    params: villageNameParamsSchema,
    body: villageVersionBodySchema,
  }),
  relations.verifyName,
);

villagesRouter.post(
  '/:id/names/:nameId/reject',
  authenticate,
  requireRole(...REVIEWERS),
  validate({
    params: villageNameParamsSchema,
    body: villageVersionBodySchema,
  }),
  relations.rejectName,
);

villagesRouter.delete(
  '/:id/names/:nameId',
  authenticate,
  requireRole(Role.ADMIN),
  validate({ params: villageNameParamsSchema }),
  relations.removeName,
);

// ============================================================
// NEARBY PLACES MANAGEMENT
// ============================================================

villagesRouter.post(
  '/:id/nearby',
  authenticate,
  requireRole(...EDITORS),
  validate({
    params: villageIdParamsSchema,
    body: createNearbyPlaceBodySchema,
  }),
  relations.addNearby,
);

villagesRouter.delete(
  '/:id/nearby/:relationId',
  authenticate,
  requireRole(Role.ADMIN),
  validate({ params: nearbyRelationParamsSchema }),
  relations.removeNearby,
);

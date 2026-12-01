import { Router } from 'express';
import { validate } from '../../shared/middlewares/validate.js';
import * as controller from './population-growth.controller.js';
import { villagePopulationParamsSchema } from './population.schemas.js';

// Mounted at /villages/:villageId/population-growth. Public, like the other population reads.
export const villagePopulationGrowthRouter = Router({ mergeParams: true });
villagePopulationGrowthRouter.get('/', validate({ params: villagePopulationParamsSchema }), controller.growth);

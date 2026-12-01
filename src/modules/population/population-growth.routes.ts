import { Router, type RequestHandler } from 'express';
import { validate } from '../../shared/middlewares/validate.js';
import { populationGrowthService } from './population-growth.service.js';
import { villagePopulationParamsSchema, type VillagePopulationParams } from './population.schemas.js';

const growth: RequestHandler = async (req, res) => {
  const { villageId } = req.params as VillagePopulationParams;
  res.status(200).json({ data: await populationGrowthService.get(villageId) });
};

// Mounted at /villages/:villageId/population-growth. Public, like the other population reads.
export const villagePopulationGrowthRouter = Router({ mergeParams: true });
villagePopulationGrowthRouter.get('/', validate({ params: villagePopulationParamsSchema }), growth);

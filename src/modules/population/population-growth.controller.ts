import type { RequestHandler } from 'express';
import { populationGrowthService } from './population-growth.service.js';
import type { VillagePopulationParams } from './population.schemas.js';

export const growth: RequestHandler = async (req, res) => {
  const { villageId } = req.params as VillagePopulationParams;
  res.status(200).json({ data: await populationGrowthService.get(villageId) });
};

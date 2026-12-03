import type { RequestHandler } from 'express';
import { villageCoverageService } from './village-coverage.service.js';
import type { VillageIdParams } from './villages.schemas.js';

export const coverage: RequestHandler = async (req, res) => {
  const { id } = req.params as VillageIdParams;
  res.status(200).json({ data: await villageCoverageService.get(id) });
};

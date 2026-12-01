import type { RequestHandler } from 'express';
import { villageStatisticsService } from './village-statistics.service.js';
import type { VillageIdParams } from './villages.schemas.js';

export const statistics: RequestHandler = async (req, res) => {
  const { id } = req.params as VillageIdParams;
  res.status(200).json({ data: await villageStatisticsService.get(id) });
};

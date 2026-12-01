import { Router } from 'express';
import { authRouter } from './modules/auth/auth.routes.js';
import { changeRequestsRouter } from './modules/change-requests/change-requests.routes.js';
import { economyRouter, villageEconomyRouter } from './modules/economy/economy.routes.js';
import { eventsRouter, villageEventsRouter } from './modules/events/events.routes.js';
import { facilitiesRouter, villageFacilitiesRouter } from './modules/facilities/facilities.routes.js';
import { governoratesRouter } from './modules/governorates/governorates.routes.js';
import { heritageRouter, villageHeritageRouter } from './modules/heritage/heritage.routes.js';
import { landmarksRouter, villageLandmarksRouter } from './modules/landmarks/landmarks.routes.js';
import { populationRouter, villagePopulationRouter } from './modules/population/population.routes.js';
import { villagePopulationGrowthRouter } from './modules/population/population-growth.routes.js';
import { villagesRouter } from './modules/villages/villages.routes.js';
import { sourcesRouter } from './modules/sources/sources.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { redis } from './shared/cache.js';
import { prisma } from './shared/db.js';

const HEALTH_CHECK_TIMEOUT_MS = 2000;

async function check(probe: () => Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Health check timed out')), HEALTH_CHECK_TIMEOUT_MS);
  });

  try {
    await Promise.race([probe(), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export const router = Router();

router.get('/health', async (_req, res) => {
  const [dbUp, redisUp] = await Promise.all([
    check(() => prisma.$queryRaw`SELECT 1`),
    check(() => redis.ping()),
  ]);
  const healthy = dbUp && redisUp;

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'error',
    db: dbUp ? 'up' : 'down',
    redis: redisUp ? 'up' : 'down',
  });
});

router.use('/auth', authRouter);
router.use('/change-requests', changeRequestsRouter);
router.use('/sources', sourcesRouter);
router.use('/users', usersRouter);
router.use('/governorates', governoratesRouter);
router.use('/heritage', heritageRouter);
router.use('/villages/:villageId/heritage', villageHeritageRouter);
router.use('/events', eventsRouter);
router.use('/villages/:villageId/events', villageEventsRouter);
router.use('/landmarks', landmarksRouter);
router.use('/villages/:villageId/landmarks', villageLandmarksRouter);

router.use('/facilities', facilitiesRouter);
router.use('/villages/:villageId/facilities', villageFacilitiesRouter);

router.use('/economy', economyRouter);
router.use('/villages/:villageId/economy', villageEconomyRouter);

router.use('/population-records', populationRouter);
router.use('/villages/:villageId/population-records', villagePopulationRouter);
router.use('/villages/:villageId/population-growth', villagePopulationGrowthRouter);
router.use('/villages', villagesRouter);

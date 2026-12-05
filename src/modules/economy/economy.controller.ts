import { ownerArgs } from '../../shared/middlewares/authenticateOptional.js';
import { oneWithOwnership, withOwnership } from '../../shared/ownership.js';
import type { RequestHandler } from 'express';
import type { EconomyParams, ListEconomyQuery, VillageEconomyParams } from './economy.schemas.js';
import { economyService } from './economy.service.js';

export const update: RequestHandler = async (req, res, next) => {
  try {
    const item = await economyService.update(req.params.id as string, req.body, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (error) { next(error); }
};

export const remove: RequestHandler = async (req, res, next) => {
  try {
    await economyService.remove(req.params.id as string, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(204).send();
  } catch (error) { next(error); }
};

export const create: RequestHandler = async (req, res, next) => {
  try {
    const { villageId } = req.params as VillageEconomyParams;
    const item = await economyService.create(villageId, req.body, {
      actorId: req.user.id, requestId: req.requestId,
    });
    res.status(201).json({ data: item });
  } catch (err) {
    next(err);
  }
};

export const list: RequestHandler = async (req, res, next) => {
  try {
    const { villageId } = req.params as VillageEconomyParams;
    const query = req.query as ListEconomyQuery;
    const result = await economyService.list(villageId, query, ...ownerArgs(req, query.createdByMe));
    res.status(200).json({ data: await withOwnership(req.viewer, 'economicActivity', result.items), meta: result.meta });
  } catch (err) {
    next(err);
  }
};

export const getById: RequestHandler = async (req, res, next) => {
  try {
    const { id } = req.params as EconomyParams;
    const item = await economyService.getById(id);
    res.status(200).json({ data: await oneWithOwnership(req.viewer, 'economicActivity', item) });
  } catch (err) {
    next(err);
  }
};

export const verify: RequestHandler = async (req, res, next) => {
  try {
    const item = await economyService.review(req.params.id as string, req.body, 'VERIFIED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

export const reject: RequestHandler = async (req, res, next) => {
  try {
    const item = await economyService.review(req.params.id as string, req.body, 'REJECTED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

import { ownerArgs } from '../../shared/middlewares/authenticateOptional.js';
import { oneWithOwnership, withOwnership } from '../../shared/ownership.js';
import type { RequestHandler } from 'express';
import type { HeritageParams, ListHeritageQuery, VillageHeritageParams } from './heritage.schemas.js';
import { heritageService } from './heritage.service.js';

export const create: RequestHandler = async (req, res, next) => {
  try {
    const item = await heritageService.create(req.params.villageId as string, req.body, {
      actorId: req.user.id, requestId: req.requestId,
    });
    res.status(201).json({ data: item });
  } catch (err) { next(err); }
};
export const update: RequestHandler = async (req, res, next) => {
  try {
    const item = await heritageService.update(req.params.id as string, req.body, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};
export const remove: RequestHandler = async (req, res, next) => {
  try {
    await heritageService.remove(req.params.id as string, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(204).send();
  } catch (err) { next(err); }
};

export const list: RequestHandler = async (req, res, next) => {
  try {
    const { villageId } = req.params as VillageHeritageParams;
    const query = req.query as ListHeritageQuery;
    const result = await heritageService.list(villageId, query, ...ownerArgs(req, query.createdByMe));
    res.status(200).json({ data: await withOwnership(req.viewer, 'heritageItem', result.items), meta: result.meta });
  } catch (err) {
    next(err);
  }
};

export const getById: RequestHandler = async (req, res, next) => {
  try {
    const { id } = req.params as HeritageParams;
    const item = await heritageService.getById(id);
    res.status(200).json({ data: await oneWithOwnership(req.viewer, 'heritageItem', item) });
  } catch (err) {
    next(err);
  }
};

export const verify: RequestHandler = async (req, res, next) => {
  try {
    const item = await heritageService.review(req.params.id as string, req.body, 'VERIFIED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

export const reject: RequestHandler = async (req, res, next) => {
  try {
    const item = await heritageService.review(req.params.id as string, req.body, 'REJECTED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

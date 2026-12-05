import { ownerArgs } from '../../shared/middlewares/authenticateOptional.js';
import { oneWithOwnership, withOwnership } from '../../shared/ownership.js';
import type { RequestHandler } from 'express';
import type { LandmarkParams, ListLandmarksQuery, VillageLandmarksParams } from './landmarks.schemas.js';
import { landmarkService } from './landmarks.service.js';

export const update: RequestHandler = async (req, res, next) => {
  try {
    const result = await landmarkService.update(req.params.id as string, req.body, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: result });
  } catch (error) { next(error); }
};

export const remove: RequestHandler = async (req, res, next) => {
  try {
    await landmarkService.remove(req.params.id as string, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(204).send();
  } catch (error) { next(error); }
};

export const create: RequestHandler = async (req, res, next) => {
  try {
    const { villageId } = req.params as VillageLandmarksParams;
    const landmark = await landmarkService.create(villageId, req.body, {
      actorId: req.user.id, requestId: req.requestId,
    });
    res.status(201).json({ data: landmark });
  } catch (err) {
    next(err);
  }
};

export const list: RequestHandler = async (req, res, next) => {
  try {
    const { villageId } = req.params as VillageLandmarksParams;
    const query = req.query as ListLandmarksQuery;
    const result = await landmarkService.list(villageId, query, ...ownerArgs(req, query.createdByMe));
    res.status(200).json({ data: await withOwnership(req.viewer, 'landmark', result.items), meta: result.meta });
  } catch (err) {
    next(err);
  }
};

export const getById: RequestHandler = async (req, res, next) => {
  try {
    const { id } = req.params as LandmarkParams;
    const landmark = await landmarkService.getById(id);
    res.status(200).json({ data: await oneWithOwnership(req.viewer, 'landmark', landmark) });
  } catch (err) {
    next(err);
  }
};

export const verify: RequestHandler = async (req, res, next) => {
  try {
    const item = await landmarkService.review(req.params.id as string, req.body, 'VERIFIED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

export const reject: RequestHandler = async (req, res, next) => {
  try {
    const item = await landmarkService.review(req.params.id as string, req.body, 'REJECTED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

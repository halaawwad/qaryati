import { ownerArgs } from '../../shared/middlewares/authenticateOptional.js';
import { oneWithOwnership, withOwnership } from '../../shared/ownership.js';
import type { RequestHandler } from 'express';
import type { EventParams, ListEventsQuery, VillageEventsParams } from './events.schemas.js';
import { eventService } from './events.service.js';

export const create: RequestHandler = async (req, res, next) => {
  try {
    const item = await eventService.create(req.params.villageId as string, req.body, {
      actorId: req.user.id, requestId: req.requestId,
    });
    res.status(201).json({ data: item });
  } catch (err) { next(err); }
};
export const update: RequestHandler = async (req, res, next) => {
  try {
    const item = await eventService.update(req.params.id as string, req.body, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};
export const remove: RequestHandler = async (req, res, next) => {
  try {
    await eventService.remove(req.params.id as string, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(204).send();
  } catch (err) { next(err); }
};

export const list: RequestHandler = async (req, res, next) => {
  try {
    const { villageId } = req.params as VillageEventsParams;
    const query = req.query as ListEventsQuery;
    const result = await eventService.list(villageId, query, ...ownerArgs(req, query.createdByMe));
    res.status(200).json({ data: await withOwnership(req.viewer, 'historicalEvent', result.items), meta: result.meta });
  } catch (err) {
    next(err);
  }
};

export const getById: RequestHandler = async (req, res, next) => {
  try {
    const { id } = req.params as EventParams;
    const event = await eventService.getById(id);
    res.status(200).json({ data: await oneWithOwnership(req.viewer, 'historicalEvent', event) });
  } catch (err) {
    next(err);
  }
};

export const verify: RequestHandler = async (req, res, next) => {
  try {
    const item = await eventService.review(req.params.id as string, req.body, 'VERIFIED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

export const reject: RequestHandler = async (req, res, next) => {
  try {
    const item = await eventService.review(req.params.id as string, req.body, 'REJECTED', {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: item });
  } catch (err) { next(err); }
};

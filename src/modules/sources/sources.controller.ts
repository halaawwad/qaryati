import { ownerArgs } from '../../shared/middlewares/authenticateOptional.js';
import { oneWithOwnership, withOwnership } from '../../shared/ownership.js';
import type { RequestHandler } from 'express';
import type { ListSourcesQuery, SourceParams } from './sources.schemas.js';
import { sourceService } from './sources.service.js';

const review = (target: 'VERIFIED' | 'REJECTED'): RequestHandler => async (req, res, next) => {
  try {
    const { id } = req.params as SourceParams;
    const result = await sourceService.review(id, req.body, target, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: result });
  } catch (err) { next(err); }
};
export const verify = review('VERIFIED');
export const reject = review('REJECTED');

export const softDelete: RequestHandler = async (req, res, next) => {
  try {
    const { id } = req.params as SourceParams;
    const result = await sourceService.softDelete(id, req.body, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: result });
  } catch (err) {
    next(err);
  }
};

export const update: RequestHandler = async (req, res, next) => {
  try {
    const { id } = req.params as SourceParams;
    const source = await sourceService.update(id, req.body, {
      actorId: req.user.id, role: req.user.role, requestId: req.requestId,
    });
    res.status(200).json({ data: source });
  } catch (err) {
    next(err);
  }
};

export const create: RequestHandler = async (req, res, next) => {
  try {
    const source = await sourceService.create(req.body, { actorId: req.user.id, requestId: req.requestId });
    res.status(201).json({ data: source });
  } catch (err) {
    next(err);
  }
};

export const list: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as ListSourcesQuery;
    const result = await sourceService.list(query, ...ownerArgs(req, query.createdByMe));
    res.status(200).json({ data: await withOwnership(req.viewer, 'source', result.items), meta: result.meta });
  } catch (err) {
    next(err);
  }
};

export const getById: RequestHandler = async (req, res, next) => {
  try {
    const { id } = req.params as SourceParams;
    const source = await sourceService.getById(id);
    res.status(200).json({ data: await oneWithOwnership(req.viewer, 'source', source) });
  } catch (err) {
    next(err);
  }
};

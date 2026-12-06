import type { Role } from '@prisma/client';
import type { RequestHandler, Response } from 'express';
import { authService } from '../../modules/auth/auth.service.js';
import { prisma } from '../db.js';
import { UnauthorizedError } from '../errors.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /**
       * Set only by authenticateOptional, for personalising public reads (isOwn, createdByMe).
       * It grants nothing: protected routes keep using `authenticate` and `req.user`.
       */
      viewer?: { id: string; role: Role };
      /** 'invalid' when an Authorization header was sent but did not identify an active account. */
      viewerCredential?: 'none' | 'valid' | 'invalid';
    }
  }
}

export interface OptionalAuthDeps {
  verify(token: string): { id: string; role: Role };
  findUser(id: string): Promise<{ id: string; role: Role; isActive: boolean } | null>;
}

const defaultDeps: OptionalAuthDeps = {
  verify: (token) => authService.verifyAccessToken(token),
  findUser: (id) => prisma.user.findUnique({ where: { id }, select: { id: true, role: true, isActive: true } }),
};

/** Responses of personalised routes depend on the Authorization header; shared caches must key on it. */
export function markPersonalised(res: Response, personalised: boolean): void {
  res.vary('Authorization');
  if (personalised) res.set('Cache-Control', 'private, no-store');
}

/**
 * Optional authentication for public reads.
 * - No header: anonymous, response identical to before.
 * - Malformed, invalid, expired or wrongly signed token (verified with the same function as
 *   `authenticate`, never a decoded payload): anonymous. The read still succeeds.
 * - Valid token: the account is looked up; a missing or inactive account is anonymous, so a
 *   deactivated user's unexpired token never receives personalised data on this path.
 * - A database failure is passed on as an error, not mistaken for an invalid credential.
 */
export function createAuthenticateOptional(deps: OptionalAuthDeps = defaultDeps): RequestHandler {
  return async (req, res, next) => {
    req.viewer = undefined;
    const header = req.get('Authorization');
    markPersonalised(res, header !== undefined);
    if (header === undefined) { req.viewerCredential = 'none'; next(); return; }

    const [scheme, token, extra] = header.split(' ');
    let claims: { id: string; role: Role };
    try {
      if (scheme !== 'Bearer' || !token || extra !== undefined) throw new UnauthorizedError();
      claims = deps.verify(token);
    } catch (err) {
      if (!(err instanceof UnauthorizedError)) { next(err); return; }
      req.viewerCredential = 'invalid'; next(); return;
    }

    try {
      const user = await deps.findUser(claims.id);
      if (!user || !user.isActive) { req.viewerCredential = 'invalid'; next(); return; }
      // The current role comes from the account, not from a token issued before a role change.
      req.viewer = { id: user.id, role: user.role };
      req.viewerCredential = 'valid';
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const authenticateOptional = createAuthenticateOptional();

/** createdByMe needs a verified, active account; it never falls back to unfiltered public results. */
export function ownerFilter(req: { viewer?: { id: string } }, createdByMe: boolean | undefined): string | undefined {
  if (!createdByMe) return undefined;
  if (!req.viewer) throw new UnauthorizedError('Authentication is required to list your own records');
  return req.viewer.id;
}

/** Extra service argument for an owner-filtered list; none at all for ordinary lists (unchanged calls). */
export function ownerArgs(req: { viewer?: { id: string } }, createdByMe: boolean | undefined): [] | [string] {
  const owner = ownerFilter(req, createdByMe);
  return owner === undefined ? [] : [owner];
}

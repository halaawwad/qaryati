import { z } from 'zod';

/** `createdByMe=true` lists only the caller's own records; it requires a valid, active session. */
export const createdByMeParam = z.enum(['true', 'false']).transform((value) => value === 'true').optional();

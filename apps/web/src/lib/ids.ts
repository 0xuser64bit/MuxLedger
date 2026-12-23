import { z } from 'zod';

const uuidSchema = z.uuid();

/** Returns true only for canonical UUID strings accepted by the operator API. */
export function isUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}

/** An ID from a query string. Anything else, including a repeated parameter, is ignored. */
export function uuidParam(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && isUuid(value) ? value : undefined;
}

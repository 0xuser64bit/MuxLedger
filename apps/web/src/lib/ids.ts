import { z } from 'zod';

const uuidSchema = z.uuid();

/** Returns true only for canonical UUID strings accepted by the operator API. */
export function isUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}

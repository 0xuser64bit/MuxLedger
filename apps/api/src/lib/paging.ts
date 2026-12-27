import { z } from 'zod';

export interface PageQuery {
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

/** What every list takes besides its own filters. Use with `offsetNeedsLimit`. */
export const pageFields = {
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
};

export function offsetNeedsLimit<Schema extends z.ZodType<PageQuery>>(schema: Schema): Schema {
  return schema.refine(({ limit, offset }) => offset === undefined || limit !== undefined, {
    path: ['limit'],
  });
}

/** Without a limit a list is returned whole, which SQLite writes as `LIMIT -1`. */
export function limitAndOffset({ limit = -1, offset = 0 }: PageQuery) {
  return { limit, offset };
}

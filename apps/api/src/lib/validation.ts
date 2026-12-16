import type { z } from 'zod';

import { AppError } from './errors.js';

/**
 * Parses untrusted input with a Zod schema. Failures become safe 400 errors
 * without echoing raw input or detailed schema messages.
 */
export function parseInput<Output>(schema: z.ZodType<Output>, input: unknown): Output {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new AppError('validation_error', 'Request validation failed', 400);
  }

  return result.data;
}

export function validationError(): AppError {
  return new AppError('validation_error', 'Request validation failed', 400);
}

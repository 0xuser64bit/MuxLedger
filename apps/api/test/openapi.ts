import { readFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Operation {
  readonly security?: readonly unknown[];
  readonly parameters?: readonly { readonly name: string; readonly in: string }[];
  readonly requestBody?: Content;
  readonly responses: Readonly<Record<string, Partial<Content> & { readonly description: string }>>;
}

interface Content {
  readonly content: Readonly<Record<string, { readonly schema: Json }>>;
}

export const openapi = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../../../docs/openapi.json'), 'utf8'),
) as {
  readonly paths: Readonly<Record<string, Readonly<Record<string, Operation>>>>;
  readonly webhooks: Readonly<Record<string, { readonly post: Operation }>>;
  readonly components: { readonly schemas: Readonly<Record<string, Json>> };
};

/** Puts each referenced schema in place of its `$ref`. None of ours refer to themselves. */
function inline(value: Json): Json {
  if (Array.isArray(value)) {
    return value.map(inline);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof value.$ref === 'string') {
    const name = value.$ref.replace('#/components/schemas/', '');
    const target = openapi.components.schemas[name];
    if (target === undefined) {
      throw new Error(`docs/openapi.json refers to ${name}, which it does not define`);
    }
    return inline(target);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inline(item)]));
}

/** Turns the JSON schema of a documented body into something that can check a real one. */
export function documented(body: Partial<Content> | undefined): z.ZodType {
  const schema = body?.content?.['application/json']?.schema;
  if (schema === undefined) {
    throw new Error('docs/openapi.json does not describe this body');
  }
  return z.fromJSONSchema(inline(schema) as Parameters<typeof z.fromJSONSchema>[0]);
}

export function documentedWebhook(type: string): z.ZodType {
  return documented(openapi.webhooks[type]?.post.requestBody);
}

import { v4 as uuidv4 } from 'uuid';
import {
  ApiRequest,
  Collection,
  CollectionItem,
  CollectionFolder,
  HttpMethod,
  AuthType,
  BodyType,
} from '../types';

export function newId(): string {
  return uuidv4();
}

export function now(): string {
  return new Date().toISOString();
}

// ─── REQUEST BUILDER ─────────────────────────────────────────────────────────

export interface QuickRequestOptions {
  method?: HttpMethod;
  url: string;
  name?: string;
  headers?: Record<string, string>;
  params?: Record<string, string>;
  body?: string;
  bodyType?: BodyType;
  authType?: AuthType;
  authToken?: string;
  authUser?: string;
  authPass?: string;
  authApiKey?: string;
  authApiValue?: string;
  authApiIn?: 'header' | 'query';
  timeout?: number;
  testScript?: string;
}

export function buildRequest(opts: QuickRequestOptions): ApiRequest {
  // Only apply a body type if body data was actually provided
  const bodyType = (opts.body ? opts.bodyType : undefined) ?? 'none';

  let parsedJson: Record<string, unknown> | undefined;
  if (bodyType === 'json' && opts.body) {
    try { parsedJson = JSON.parse(opts.body); } catch { /* raw string body */ }
  }

  let parsedUrlencoded: Record<string, string> | undefined;
  if (bodyType === 'urlencoded' && opts.body) {
    parsedUrlencoded = Object.fromEntries(new URLSearchParams(opts.body));
  }

  return {
    id: newId(),
    name: opts.name,
    method: opts.method ?? 'GET',
    url: opts.url,
    headers: opts.headers ?? {},
    params: opts.params ?? {},
    auth: buildAuth(opts),
    body: {
      type: bodyType,
      raw: bodyType !== 'none' ? opts.body : undefined,
      json: bodyType === 'json' ? (parsedJson ?? undefined) : undefined,
      urlencoded: bodyType === 'urlencoded' ? (parsedUrlencoded ?? undefined) : undefined,
    },
    timeout: opts.timeout,
    testScript: opts.testScript,
  };
}

function buildAuth(opts: QuickRequestOptions): ApiRequest['auth'] {
  switch (opts.authType) {
    case 'bearer':
      return { type: 'bearer', bearer: { token: opts.authToken ?? '' } };
    case 'basic':
      return { type: 'basic', basic: { username: opts.authUser ?? '', password: opts.authPass ?? '' } };
    case 'apikey':
      return {
        type: 'apikey',
        apikey: {
          key: opts.authApiKey ?? 'X-API-Key',
          value: opts.authApiValue ?? '',
          in: opts.authApiIn ?? 'header',
        },
      };
    default:
      return { type: 'none' };
  }
}

// ─── POSTMAN IMPORT ──────────────────────────────────────────────────────────

export function importPostmanCollection(raw: unknown): Collection | null {
  try {
    const pm = raw as Record<string, unknown>;
    const info = pm['info'] as Record<string, string>;
    const items = pm['item'] as unknown[];

    if (!info || !items) return null;

    const id = newId();
    const ts = now();

    return {
      id,
      name: info['name'] ?? 'Imported Collection',
      description: info['description'],
      version: '1.0.0',
      items: flattenPostmanItems(items),
      variables: extractPostmanVars(pm['variable'] as unknown[]),
      createdAt: ts,
      updatedAt: ts,
    };
  } catch {
    return null;
  }
}

/** Recursively walk Postman items, flattening any folders into a flat list. */
function flattenPostmanItems(items: unknown[]): CollectionItem[] {
  const result: CollectionItem[] = [];
  for (const item of items) {
    const raw = item as Record<string, unknown>;
    // Folder: has nested 'item' array but no 'request'
    if (!raw['request'] && Array.isArray(raw['item'])) {
      result.push(...flattenPostmanItems(raw['item'] as unknown[]));
    } else {
      const converted = convertPostmanItem(raw);
      if (converted) result.push(converted);
    }
  }
  return result;
}

function convertPostmanItem(item: Record<string, unknown>): CollectionItem | null {
  const req = item['request'] as Record<string, unknown>;
  if (!req) return null;

  const url = extractPostmanUrl(req['url']);
  if (!url) return null;

  const rawHeaders = (req['header'] as Array<{ key: string; value: string }>) ?? [];
  const headers: Record<string, string> = {};
  for (const h of rawHeaders) {
    if (h.key) headers[h.key] = h.value ?? '';
  }

  const body = extractPostmanBody(req['body'] as Record<string, unknown>);

  return {
    id: newId(),
    name: String(item['name'] ?? url),
    description: String(item['description'] ?? ''),
    request: {
      id: newId(),
      name: String(item['name']),
      method: (String(req['method'] ?? 'GET').toUpperCase()) as HttpMethod,
      url,
      headers,
      params: {},
      auth: extractPostmanAuth(req['auth'] as Record<string, unknown>),
      body,
    },
    assertions: [],
  };
}

function extractPostmanUrl(urlRaw: unknown): string {
  if (typeof urlRaw === 'string') return urlRaw;
  if (typeof urlRaw === 'object' && urlRaw !== null) {
    const u = urlRaw as Record<string, unknown>;
    return String(u['raw'] ?? '');
  }
  return '';
}

function extractPostmanBody(body: Record<string, unknown> | undefined): ApiRequest['body'] {
  if (!body) return { type: 'none' };
  const mode = String(body['mode'] ?? 'none');

  switch (mode) {
    case 'raw': return { type: 'json', raw: String(body['raw'] ?? '') };
    case 'urlencoded': {
      const items = (body['urlencoded'] as Array<{ key: string; value: string }>) ?? [];
      const form: Record<string, string> = {};
      for (const i of items) form[i.key] = i.value;
      return { type: 'urlencoded', urlencoded: form };
    }
    case 'formdata': {
      const items = (body['formdata'] as Array<{ key: string; value: string }>) ?? [];
      const form: Record<string, string> = {};
      for (const i of items) form[i.key] = i.value;
      return { type: 'form', form };
    }
    default: return { type: 'none' };
  }
}

function extractPostmanAuth(auth: Record<string, unknown> | undefined): ApiRequest['auth'] {
  if (!auth) return { type: 'none' };
  const type = String(auth['type'] ?? 'none');

  if (type === 'bearer') {
    const items = auth['bearer'] as Array<{ key: string; value: string }>;
    const token = items?.find(i => i.key === 'token')?.value ?? '';
    return { type: 'bearer', bearer: { token } };
  }
  if (type === 'basic') {
    const items = auth['basic'] as Array<{ key: string; value: string }>;
    const u = items?.find(i => i.key === 'username')?.value ?? '';
    const p = items?.find(i => i.key === 'password')?.value ?? '';
    return { type: 'basic', basic: { username: u, password: p } };
  }
  return { type: 'none' };
}

function extractPostmanVars(vars: unknown[]): Record<string, string> {
  if (!vars) return {};
  const result: Record<string, string> = {};
  for (const v of vars) {
    const item = v as Record<string, string>;
    if (item.key) result[item.key] = item.value ?? '';
  }
  return result;
}

// ─── EXPORT ──────────────────────────────────────────────────────────────────

function isFolder(item: CollectionItem | CollectionFolder): item is CollectionFolder {
  return 'items' in item;
}

function convertItem(item: CollectionItem | CollectionFolder): Record<string, unknown> {
  if (isFolder(item)) {
    return {
      name: item.name,
      item: item.items.map(convertItem),
    };
  }

  const ci = item as CollectionItem;
  const req = ci.request;
  return {
    name: ci.name,
    request: {
      method: req.method,
      url: { raw: req.url },
      header: Object.entries(req.headers).map(([k, v]) => ({ key: k, value: v })),
      body: {
        mode: req.body.type === 'json' ? 'raw' : req.body.type,
        raw: req.body.raw ?? '',
      },
    },
  };
}

export function exportAsPostman(collection: Collection): Record<string, unknown> {
  return {
    info: {
      name: collection.name,
      description: collection.description,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: collection.items.map(convertItem),
    variable: Object.entries(collection.variables ?? {}).map(([k, v]) => ({
      key: k, value: v,
    })),
  };
}

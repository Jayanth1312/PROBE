import { ApiRequest, Environment } from '../types';
import { getConfig, getEnvironment, getEnvironmentByName } from '../storage';

// ─── INTERPOLATION ───────────────────────────────────────────────────────────

/**
 * Resolves {{variable}} placeholders in a string.
 * Sources (in priority order): dynamic vars > env vars > collection vars > process.env
 */
export function interpolate(
  value: string,
  envVars: Record<string, string>,
  dynamicVars: Record<string, string> = {}
): string {
  return value.replace(/\{\{([^}]+)\}\}/g, (match, key) => {
    const k = key.trim();
    if (k in dynamicVars) return dynamicVars[k];
    if (k in envVars) return envVars[k];
    if (process.env[k] !== undefined) return process.env[k]!;
    return match; // leave unresolved vars as-is
  });
}

/** Interpolate all string values in an object (deep) */
export function interpolateObject(
  obj: Record<string, unknown>,
  envVars: Record<string, string>,
  dynamicVars: Record<string, string> = {}
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      result[key] = interpolate(value, envVars, dynamicVars);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = interpolateObject(value as Record<string, unknown>, envVars, dynamicVars);
    } else if (Array.isArray(value)) {
      result[key] = value.map(v =>
        typeof v === 'string' ? interpolate(v, envVars, dynamicVars) : v
      );
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** Resolve all variables in a request before execution */
export function resolveRequest(
  request: ApiRequest,
  envVars: Record<string, string>,
  collectionVars: Record<string, string> = {},
  dynamicVars: Record<string, string> = {}
): ApiRequest {
  const allVars = { ...collectionVars, ...envVars, ...dynamicVars };

  const resolved: ApiRequest = {
    ...request,
    url: interpolate(request.url, allVars),
    headers: interpolateObject(request.headers as Record<string, unknown>, allVars) as Record<string, string>,
    params: interpolateObject(request.params as Record<string, unknown>, allVars) as Record<string, string>,
  };

  // Resolve auth
  if (request.auth.bearer?.token) {
    resolved.auth = {
      ...request.auth,
      bearer: { token: interpolate(request.auth.bearer.token, allVars) },
    };
  }
  if (request.auth.basic) {
    resolved.auth = {
      ...request.auth,
      basic: {
        username: interpolate(request.auth.basic.username, allVars),
        password: interpolate(request.auth.basic.password, allVars),
      },
    };
  }
  if (request.auth.apikey) {
    resolved.auth = {
      ...request.auth,
      apikey: {
        ...request.auth.apikey,
        value: interpolate(request.auth.apikey.value, allVars),
      },
    };
  }

  // Resolve body — each branch chains off the previous resolved state
  if (request.body.raw) {
    resolved.body = { ...request.body, raw: interpolate(request.body.raw, allVars) };
  }
  if (request.body.json) {
    resolved.body = {
      ...resolved.body,
      json: interpolateObject(request.body.json, allVars) as Record<string, unknown>,
    };
  }
  if (request.body.form) {
    resolved.body = {
      ...resolved.body,
      form: interpolateObject(request.body.form as Record<string, unknown>, allVars) as Record<string, string>,
    };
  }
  if (request.body.urlencoded) {
    resolved.body = {
      ...resolved.body,
      urlencoded: interpolateObject(request.body.urlencoded as Record<string, unknown>, allVars) as Record<string, string>,
    };
  }

  return resolved;
}

// ─── ENV LOADING ─────────────────────────────────────────────────────────────

export function loadEnvVars(envNameOrId?: string): Record<string, string> {
  if (!envNameOrId) {
    const config = getConfig();
    if (!config.activeEnvironment) return {};
    envNameOrId = config.activeEnvironment;
  }

  const env =
    getEnvironmentByName(envNameOrId) ?? getEnvironment(envNameOrId);
  if (!env) return {};

  const vars: Record<string, string> = {};
  for (const v of env.variables) {
    if (v.enabled) vars[v.key] = v.value;
  }
  return vars;
}

// ─── BUILT-IN DYNAMIC VARS ───────────────────────────────────────────────────

export function getBuiltinVars(): Record<string, string> {
  const now = new Date();
  return {
    $timestamp: String(now.getTime()),
    $isoTimestamp: now.toISOString(),
    $randomInt: String(Math.floor(Math.random() * 1000000)),
    $guid: crypto.randomUUID(),
    $randomEmail: `user${Math.floor(Math.random() * 10000)}@example.com`,
    $randomName: ['Alice', 'Bob', 'Charlie', 'Diana', 'Eve'][Math.floor(Math.random() * 5)],
    $randomFloat: String((Math.random() * 1000).toFixed(2)),
    $randomBoolean: String(Math.random() > 0.5),
  };
}

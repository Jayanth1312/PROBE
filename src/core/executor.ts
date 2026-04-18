import axios, { AxiosRequestConfig, AxiosResponse, AxiosError } from 'axios';
import FormData from 'form-data';
import {
  ApiRequest,
  ApiResponse,
  ExecutionResult,
  AuthConfig,
  RequestBody,
} from '../types';
import { getConfig } from '../storage';

// ─── AUTH HEADER BUILDER ─────────────────────────────────────────────────────

function buildAuthHeaders(auth: AuthConfig): Record<string, string> {
  switch (auth.type) {
    case 'bearer':
      if (auth.bearer?.token) {
        return { Authorization: `Bearer ${auth.bearer.token}` };
      }
      break;
    case 'basic':
      if (auth.basic) {
        const encoded = Buffer.from(
          `${auth.basic.username}:${auth.basic.password}`
        ).toString('base64');
        return { Authorization: `Basic ${encoded}` };
      }
      break;
    case 'apikey':
      if (auth.apikey?.in === 'header') {
        return { [auth.apikey.key]: auth.apikey.value };
      }
      break;
    case 'oauth2':
      if (auth.oauth2?.accessToken) {
        return { Authorization: `Bearer ${auth.oauth2.accessToken}` };
      }
      break;
  }
  return {};
}

function buildAuthParams(auth: AuthConfig): Record<string, string> {
  if (auth.type === 'apikey' && auth.apikey?.in === 'query') {
    return { [auth.apikey.key]: auth.apikey.value };
  }
  return {};
}

// ─── BODY BUILDER ────────────────────────────────────────────────────────────

function buildBody(
  body: RequestBody
): { data: unknown; contentType?: string } {
  switch (body.type) {
    case 'json':
      return {
        data: body.json !== undefined ? JSON.stringify(body.json) : body.raw,
        contentType: 'application/json',
      };
    case 'raw':
      return { data: body.raw };
    case 'form': {
      const fd = new FormData();
      if (body.form) {
        for (const [k, v] of Object.entries(body.form)) fd.append(k, v);
      }
      return { data: fd, contentType: fd.getHeaders()['content-type'] };
    }
    case 'urlencoded': {
      const params = new URLSearchParams(body.urlencoded ?? {});
      return {
        data: params.toString(),
        contentType: 'application/x-www-form-urlencoded',
      };
    }
    default:
      return { data: undefined };
  }
}

// ─── RESPONSE PARSER ─────────────────────────────────────────────────────────

function parseResponseBody(res: AxiosResponse): { parsed: unknown; raw: string } {
  const ct = res.headers['content-type'] ?? '';
  const raw =
    typeof res.data === 'string'
      ? res.data
      : JSON.stringify(res.data);

  if (ct.includes('application/json') || typeof res.data === 'object') {
    return { parsed: res.data, raw };
  }
  return { parsed: raw, raw };
}

// ─── MAIN EXECUTOR ───────────────────────────────────────────────────────────

export async function executeRequest(
  request: ApiRequest
): Promise<ExecutionResult> {
  const config = getConfig();
  const start = Date.now();

  const authHeaders = buildAuthHeaders(request.auth);
  const authParams = buildAuthParams(request.auth);
  const { data, contentType } = buildBody(request.body);

  const headers: Record<string, string> = {
    ...request.headers,
    ...authHeaders,
  };

  if (contentType && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = contentType;
  }

  const params = { ...request.params, ...authParams };

  const axiosConfig: AxiosRequestConfig = {
    method: request.method,
    url: request.url,
    headers,
    params: Object.keys(params).length ? params : undefined,
    data,
    timeout: request.timeout ?? config.defaultTimeout,
    maxRedirects: request.followRedirects === false ? 0 : 10,
    validateStatus: () => true, // don't throw on non-2xx
    responseType: 'text',
    transformResponse: [(rawData: string) => {
      // Try to parse JSON, fall back to raw text
      try {
        return JSON.parse(rawData);
      } catch {
        return rawData;
      }
    }],
  };

  try {
    const res = await axios(axiosConfig);
    const end = Date.now();
    const { parsed, raw } = parseResponseBody(res);

    const responseHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers)) {
      responseHeaders[k] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    }

    const response: ApiResponse = {
      status: res.status,
      statusText: res.statusText,
      headers: responseHeaders,
      body: parsed,
      rawBody: raw,
      size: Buffer.byteLength(raw, 'utf-8'),
      time: end - start,
      requestId: request.id,
      timestamp: new Date().toISOString(),
    };

    return {
      request,
      response,
      tests: [],
      timings: { start, end, total: end - start },
    };
  } catch (err) {
    const end = Date.now();
    const axiosErr = err as AxiosError;

    // Handle connection errors (no response)
    if (axiosErr.code === 'ECONNREFUSED') {
      return {
        request,
        response: null,
        error: `Connection refused — is the server running at ${request.url}?`,
        tests: [],
        timings: { start, end, total: end - start },
      };
    }
    if (axiosErr.code === 'ENOTFOUND') {
      return {
        request,
        response: null,
        error: `Host not found: ${request.url}`,
        tests: [],
        timings: { start, end, total: end - start },
      };
    }
    if (axiosErr.code === 'ETIMEDOUT' || axiosErr.message?.includes('timeout')) {
      return {
        request,
        response: null,
        error: `Request timed out after ${request.timeout ?? config.defaultTimeout}ms`,
        tests: [],
        timings: { start, end, total: end - start },
      };
    }

    return {
      request,
      response: null,
      error: axiosErr.message ?? 'Unknown error',
      tests: [],
      timings: { start, end, total: end - start },
    };
  }
}

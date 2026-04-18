// ─── HTTP ───────────────────────────────────────────────────────────────────

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type AuthType = 'none' | 'bearer' | 'basic' | 'apikey' | 'oauth2';

export interface AuthConfig {
  type: AuthType;
  bearer?: { token: string };
  basic?: { username: string; password: string };
  apikey?: { key: string; value: string; in: 'header' | 'query' };
  oauth2?: { accessToken: string };
}

export type BodyType = 'none' | 'json' | 'form' | 'urlencoded' | 'raw' | 'binary';

export interface RequestBody {
  type: BodyType;
  raw?: string;
  json?: Record<string, unknown>;
  form?: Record<string, string>;
  urlencoded?: Record<string, string>;
}

// ─── REQUEST / RESPONSE ─────────────────────────────────────────────────────

export interface ApiRequest {
  id: string;
  name?: string;
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  params: Record<string, string>;
  auth: AuthConfig;
  body: RequestBody;
  timeout?: number;
  followRedirects?: boolean;
  preRequestScript?: string;
  testScript?: string;
}

export interface ApiResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: unknown;
  rawBody: string;
  size: number;
  time: number;
  requestId: string;
  timestamp: string;
}

export interface ExecutionResult {
  request: ApiRequest;
  response: ApiResponse | null;
  error?: string;
  tests: TestResult[];
  timings: {
    start: number;
    end: number;
    total: number;
  };
}

// ─── TESTS / ASSERTIONS ─────────────────────────────────────────────────────

export interface TestAssertion {
  name: string;
  type: AssertionType;
  target?: string; // jsonpath or header name
  operator?: AssertionOperator;
  expected?: unknown;
}

export type AssertionType =
  | 'status'
  | 'statusText'
  | 'responseTime'
  | 'bodyContains'
  | 'bodyEquals'
  | 'jsonPath'
  | 'header'
  | 'jsonSchema'
  | 'script';

export type AssertionOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'notContains'
  | 'greaterThan'
  | 'lessThan'
  | 'exists'
  | 'notExists'
  | 'matches'; // regex

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  actual?: unknown;
  expected?: unknown;
}

// ─── COLLECTIONS ────────────────────────────────────────────────────────────

export interface CollectionItem {
  id: string;
  name: string;
  request: ApiRequest;
  assertions: TestAssertion[];
  description?: string;
}

export interface CollectionFolder {
  id: string;
  name: string;
  items: (CollectionItem | CollectionFolder)[];
  description?: string;
}

export interface Collection {
  id: string;
  name: string;
  description?: string;
  version: string;
  items: (CollectionItem | CollectionFolder)[];
  variables: Record<string, string>;
  auth?: AuthConfig;
  createdAt: string;
  updatedAt: string;
}

// ─── ENVIRONMENTS ────────────────────────────────────────────────────────────

export interface EnvVariable {
  key: string;
  value: string;
  enabled: boolean;
  type: 'text' | 'secret';
}

export interface Environment {
  id: string;
  name: string;
  variables: EnvVariable[];
  createdAt: string;
  updatedAt: string;
}

// ─── HISTORY ────────────────────────────────────────────────────────────────

export interface HistoryEntry {
  id: string;
  request: ApiRequest;
  response: ApiResponse | null;
  error?: string;
  timestamp: string;
  duration: number;
}

// ─── RUN REPORT ─────────────────────────────────────────────────────────────

export interface RunReport {
  id: string;
  collectionId: string;
  collectionName: string;
  environmentId?: string;
  environmentName?: string;
  startedAt: string;
  finishedAt: string;
  duration: number;
  results: ExecutionResult[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    errors: number;
    totalTests: number;
    passedTests: number;
    failedTests: number;
  };
}

// ─── CONFIG ─────────────────────────────────────────────────────────────────

export interface AppConfig {
  activeEnvironment?: string;
  defaultTimeout: number;
  followRedirects: boolean;
  maxHistorySize: number;
  dataDir: string;
}

import { JSONPath } from 'jsonpath-plus';
import {
  ApiResponse,
  TestAssertion,
  TestResult,
  AssertionOperator,
} from '../types';

// ─── OPERATOR EVALUATOR ──────────────────────────────────────────────────────

function evaluate(
  operator: AssertionOperator,
  actual: unknown,
  expected: unknown
): boolean {
  switch (operator) {
    case 'equals':
      return actual == expected; // eslint-disable-line eqeqeq
    case 'notEquals':
      return actual != expected; // eslint-disable-line eqeqeq
    case 'contains':
      return String(actual).includes(String(expected));
    case 'notContains':
      return !String(actual).includes(String(expected));
    case 'greaterThan':
      return Number(actual) > Number(expected);
    case 'lessThan':
      return Number(actual) < Number(expected);
    case 'exists':
      return actual !== null && actual !== undefined;
    case 'notExists':
      return actual === null || actual === undefined;
    case 'matches':
      return new RegExp(String(expected)).test(String(actual));
    default:
      return false;
  }
}

// ─── JSONPATH HELPER ─────────────────────────────────────────────────────────

function extractJsonPath(body: unknown, path: string): unknown {
  try {
    const results = JSONPath({ path, json: body as object, wrap: false });
    return results;
  } catch {
    return undefined;
  }
}

// ─── ASSERTION RUNNER ────────────────────────────────────────────────────────

export function runAssertion(
  assertion: TestAssertion,
  response: ApiResponse
): TestResult {
  const { name, type, target, operator = 'equals', expected } = assertion;

  try {
    switch (type) {
      case 'status': {
        const passed = evaluate(operator, response.status, expected);
        return {
          name,
          passed,
          actual: response.status,
          expected,
        };
      }

      case 'statusText': {
        const passed = evaluate(operator, response.statusText, expected);
        return { name, passed, actual: response.statusText, expected };
      }

      case 'responseTime': {
        const passed = evaluate(operator, response.time, expected);
        return { name, passed, actual: response.time, expected };
      }

      case 'bodyContains': {
        const passed = response.rawBody.includes(String(expected));
        return { name, passed, actual: '(body)', expected };
      }

      case 'bodyEquals': {
        const actual = response.rawBody;
        const passed = actual === String(expected);
        return { name, passed, actual, expected };
      }

      case 'jsonPath': {
        if (!target) throw new Error('jsonPath assertion requires a target path');
        const actual = extractJsonPath(response.body, target);
        const passed = evaluate(operator, actual, expected);
        return { name, passed, actual, expected };
      }

      case 'header': {
        if (!target) throw new Error('header assertion requires a target header name');
        const actual = response.headers[target.toLowerCase()];
        const passed = evaluate(operator, actual, expected);
        return { name, passed, actual, expected };
      }

      default:
        return { name, passed: false, error: `Unknown assertion type: ${type}` };
    }
  } catch (err) {
    return {
      name,
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function runAllAssertions(
  assertions: TestAssertion[],
  response: ApiResponse
): TestResult[] {
  return assertions.map(a => runAssertion(a, response));
}

// ─── SCRIPT RUNNER (sandboxed eval) ─────────────────────────────────────────

/**
 * Runs a test script string in a sandboxed context.
 * Provides pm-like API: pm.response, pm.expect, pm.test, pm.environment
 *
 * Returns array of test results from pm.test() calls.
 */
export function runTestScript(
  script: string,
  response: ApiResponse,
  envVars: Record<string, string>
): TestResult[] {
  const results: TestResult[] = [];

  const pm = {
    response: {
      code: response.status,
      status: response.statusText,
      headers: {
        get: (name: string) => response.headers[name.toLowerCase()],
      },
      json: () => response.body,
      text: () => response.rawBody,
      responseTime: response.time,
    },
    environment: {
      get: (key: string) => envVars[key],
      set: (key: string, value: string) => {
        envVars[key] = value;
      },
    },
    test: (name: string, fn: () => void) => {
      try {
        fn();
        results.push({ name, passed: true });
      } catch (e) {
        results.push({
          name,
          passed: false,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    },
    expect: (actual: unknown) => ({
      to: {
        equal: (expected: unknown) => {
          if (actual !== expected) {
            throw new Error(`Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`);
          }
        },
        include: (substr: string) => {
          if (!String(actual).includes(substr)) {
            throw new Error(`Expected "${actual}" to include "${substr}"`);
          }
        },
        be: {
          ok: () => {
            if (!actual) throw new Error(`Expected ${actual} to be truthy`);
          },
          above: (n: number) => {
            if (Number(actual) <= n) throw new Error(`Expected ${actual} to be above ${n}`);
          },
          below: (n: number) => {
            if (Number(actual) >= n) throw new Error(`Expected ${actual} to be below ${n}`);
          },
        },
        have: {
          status: (code: number) => {
            if (response.status !== code) {
              throw new Error(`Expected status ${code}, got ${response.status}`);
            }
          },
          property: (prop: string) => {
            const body = response.body as Record<string, unknown>;
            if (!body || !(prop in body)) {
              throw new Error(`Expected response body to have property "${prop}"`);
            }
          },
        },
      },
    }),
  };

  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function('pm', script);
    fn(pm);
  } catch (err) {
    results.push({
      name: 'Script execution',
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return results;
}

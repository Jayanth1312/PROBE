import { Command } from 'commander';
import ora from 'ora';
import chalk from 'chalk';
import { HttpMethod, BodyType, AuthType } from '../types';
import { executeRequest } from '../core/executor';
import { runAllAssertions, runTestScript } from '../core/assertions';
import {
  printRequestSummary,
  printResponse,
  printTestResults,
  printError,
} from '../core/reporter';
import { buildRequest } from '../utils';
import { loadEnvVars, resolveRequest, getBuiltinVars } from '../core/variables';
import { addToHistory } from '../storage';
import { newId, now } from '../utils';

export function registerSendCommand(program: Command): void {
  program
    .command('send <url>')
    .alias('s')
    .description('Send an HTTP request')
    .option('-X, --method <method>', 'HTTP method', 'GET')
    .option('-H, --header <header...>', 'Request headers (key:value)')
    .option('-q, --query <param...>', 'Query params (key=value)')
    .option('-d, --data <body>', 'Request body')
    .option('--body-type <type>', 'Body type: json|form|urlencoded|raw', 'json')
    .option('--timeout <ms>', 'Request timeout in ms', '30000')
    .option('--no-follow-redirects', 'Disable redirect following')
    .option('-v, --verbose', 'Show request and response headers')
    .option('-e, --env <name>', 'Use named environment')
    .option('--name <name>', 'Name for this request (saved to history)')
    // Auth options
    .option('--bearer <token>', 'Bearer token auth')
    .option('--basic <user:pass>', 'Basic auth (user:pass)')
    .option('--apikey <key>', 'API key value (for header auth)')
    .option('--apikey-name <name>', 'API key header name', 'X-API-Key')
    // Test script
    .option('--test <script>', 'Inline test script (pm-compatible)')
    .option('--json', 'Output raw JSON (for piping to jq etc.)')
    .action(async (url: string, opts) => {
      const headers: Record<string, string> = {};
      for (const h of (opts.header ?? [])) {
        const colon = h.indexOf(':');
        if (colon > 0) {
          headers[h.slice(0, colon).trim()] = h.slice(colon + 1).trim();
        }
      }

      const params: Record<string, string> = {};
      for (const q of (opts.query ?? [])) {
        const eq = q.indexOf('=');
        if (eq > 0) params[q.slice(0, eq)] = q.slice(eq + 1);
      }

      let authType: AuthType = 'none';
      let authToken: string | undefined;
      let authUser: string | undefined;
      let authPass: string | undefined;

      if (opts.bearer) { authType = 'bearer'; authToken = opts.bearer; }
      else if (opts.basic) {
        const sep = opts.basic.indexOf(':');
        authType = 'basic';
        authUser = opts.basic.slice(0, sep);
        authPass = opts.basic.slice(sep + 1);
      } else if (opts.apikey) {
        authType = 'apikey';
      }

      const request = buildRequest({
        url,
        method: opts.method.toUpperCase() as HttpMethod,
        name: opts.name,
        headers,
        params,
        body: opts.data,
        bodyType: opts.bodyType as BodyType,
        timeout: parseInt(opts.timeout, 10),
        authType,
        authToken,
        authUser,
        authPass,
        authApiKey: opts.apikeyName,
        authApiValue: opts.apikey,
        authApiIn: 'header',
        testScript: opts.test,
      });

      // Resolve variables
      const envVars = loadEnvVars(opts.env);
      const builtins = getBuiltinVars();
      const resolved = resolveRequest(request, envVars, {}, builtins);

      if (opts.verbose && !opts.json) printRequestSummary(resolved);

      const spinner = opts.json ? null : ora({
        text: chalk.gray(`${resolved.method} ${resolved.url}`),
        color: 'blue',
      }).start();

      const result = await executeRequest(resolved);
      if (spinner) spinner.stop();

      // Run tests
      if (result.response && resolved.testScript) {
        const scriptResults = runTestScript(resolved.testScript, result.response, envVars);
        result.tests = scriptResults;
      }

      // Print
      if (opts.json) {
        const out = {
          status: result.response?.status ?? null,
          statusText: result.response?.statusText ?? null,
          headers: result.response?.headers ?? {},
          body: result.response?.body ?? null,
          time: result.response?.time ?? null,
          size: result.response?.size ?? null,
          timings: result.timings,
          tests: result.tests,
          error: result.error ?? null,
        };
        process.stdout.write(JSON.stringify(out, null, 2) + '\n');
      } else {
        if (!opts.verbose) printRequestSummary(resolved);
        printResponse(result, opts.verbose);
        if (result.tests.length) printTestResults(result.tests);
      }

      // Save to history
      addToHistory({
        id: newId(),
        request: resolved,
        response: result.response,
        error: result.error,
        timestamp: now(),
        duration: result.timings.total,
      });
    });
}

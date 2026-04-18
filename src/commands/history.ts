import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { getHistory, clearHistory } from '../storage';
import {
  printTable,
  printRequestSummary,
  printResponse,
  printError,
  printSuccess,
  printInfo,
} from '../core/reporter';
import { executeRequest } from '../core/executor';
import { loadEnvVars, resolveRequest, getBuiltinVars } from '../core/variables';
import { addToHistory } from '../storage';
import { newId, now } from '../utils';

export function registerHistoryCommands(program: Command): void {
  const hist = program
    .command('history')
    .alias('hist')
    .description('View and replay request history');

  // ─── LIST ─────────────────────────────────────────────────────────────────
  hist
    .command('list')
    .alias('ls')
    .description('Show recent request history')
    .option('-n, --limit <n>', 'Max entries to show', '20')
    .option('--filter <text>', 'Filter by URL or method')
    .option('--method <method>', 'Filter by HTTP method')
    .option('--status <code>', 'Filter by status code')
    .action((opts) => {
      let history = getHistory();

      if (!history.length) {
        printInfo('No request history yet. Send a request first.');
        return;
      }

      if (opts.filter) {
        const f = opts.filter.toLowerCase();
        history = history.filter(
          h => h.request.url.toLowerCase().includes(f) ||
               h.request.method.toLowerCase().includes(f)
        );
      }

      if (opts.method) {
        history = history.filter(h => h.request.method === opts.method.toUpperCase());
      }

      if (opts.status) {
        history = history.filter(h => h.response?.status === parseInt(opts.status, 10));
      }

      const limit = parseInt(opts.limit, 10);
      history = history.slice(0, limit);

      printTable(
        ['#', 'Method', 'URL', 'Status', 'Time', 'When'],
        history.map((h, i) => [
          chalk.gray(String(i + 1)),
          methodChalk(h.request.method),
          chalk.white(h.request.url.slice(0, 60)),
          h.response ? statusChalk(h.response.status) : chalk.red('ERR'),
          chalk.gray(`${h.duration}ms`),
          chalk.gray(timeAgo(h.timestamp)),
        ])
      );
    });

  // ─── SHOW ─────────────────────────────────────────────────────────────────
  hist
    .command('show <index>')
    .description('Show full details of a history entry (1-based index)')
    .action((indexStr: string) => {
      const history = getHistory();
      const index = parseInt(indexStr, 10) - 1;

      if (isNaN(index) || index < 0 || index >= history.length) {
        printError(`No history entry at index ${indexStr}`);
        return;
      }

      const entry = history[index];
      printRequestSummary(entry.request);

      if (entry.response) {
        printResponse(
          { request: entry.request, response: entry.response, tests: [], timings: { start: 0, end: entry.duration, total: entry.duration }, error: entry.error },
          true
        );
      } else {
        console.log(chalk.red(`\n Error: ${entry.error ?? 'No response'}`));
      }
    });

  // ─── REPLAY ───────────────────────────────────────────────────────────────
  hist
    .command('replay <index>')
    .description('Re-run a request from history')
    .option('-e, --env <n>', 'Use named environment')
    .option('-v, --verbose', 'Show full output')
    .action(async (indexStr: string, opts) => {
      const history = getHistory();
      const index = parseInt(indexStr, 10) - 1;

      if (isNaN(index) || index < 0 || index >= history.length) {
        printError(`No history entry at index ${indexStr}`);
        return;
      }

      const entry = history[index];
      const envVars = loadEnvVars(opts.env);
      const resolved = resolveRequest(entry.request, envVars, {}, getBuiltinVars());

      if (opts.verbose) printRequestSummary(resolved);

      const spinner = ora({
        text: chalk.gray(`Replaying: ${resolved.method} ${resolved.url}`),
        color: 'blue',
      }).start();

      const result = await executeRequest(resolved);
      spinner.stop();

      printResponse(result, opts.verbose);

      addToHistory({
        id: newId(),
        request: resolved,
        response: result.response,
        error: result.error,
        timestamp: now(),
        duration: result.timings.total,
      });
    });

  // ─── CLEAR ────────────────────────────────────────────────────────────────
  hist
    .command('clear')
    .description('Clear all request history')
    .action(() => {
      clearHistory();
      printSuccess('History cleared');
    });
}

function methodChalk(method: string): string {
  const map: Record<string, (s: string) => string> = {
    GET: chalk.green, POST: chalk.blue, PUT: chalk.yellow,
    PATCH: chalk.cyan, DELETE: chalk.red, HEAD: chalk.magenta,
  };
  return (map[method] ?? chalk.white)(method);
}

function statusChalk(status: number): string {
  if (status >= 500) return chalk.red(String(status));
  if (status >= 400) return chalk.yellow(String(status));
  if (status >= 200) return chalk.green(String(status));
  return chalk.gray(String(status));
}

function timeAgo(isoString: string): string {
  const ms = Date.now() - new Date(isoString).getTime();
  if (ms < 60000) return `${Math.floor(ms / 1000)}s ago`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m ago`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h ago`;
  return `${Math.floor(ms / 86400000)}d ago`;
}

import { Command } from 'commander';
import ora from 'ora';
import chalk from 'chalk';
import { getCollectionByName, getCollection, getEnvironmentByName, saveReport } from '../storage';
import { executeRequest } from '../core/executor';
import { runAllAssertions, runTestScript } from '../core/assertions';
import {
  printRunReport,
  printResponse,
  printTestResults,
  printError,
} from '../core/reporter';
import { loadEnvVars, resolveRequest, getBuiltinVars } from '../core/variables';
import { CollectionItem, CollectionFolder } from '../types';
import { newId, now } from '../utils';
import type { RunReport, ExecutionResult } from '../types';

function isFolder(item: CollectionItem | CollectionFolder): item is CollectionFolder {
  return 'items' in item;
}

function flattenItems(items: (CollectionItem | CollectionFolder)[]): CollectionItem[] {
  const result: CollectionItem[] = [];
  for (const item of items) {
    if (isFolder(item)) {
      result.push(...flattenItems(item.items));
    } else {
      result.push(item);
    }
  }
  return result;
}

function findFolder(items: (CollectionItem | CollectionFolder)[], name: string): CollectionFolder | undefined {
  for (const item of items) {
    if (isFolder(item)) {
      if (item.name.toLowerCase() === name.toLowerCase()) return item;
      const found = findFolder(item.items, name);
      if (found) return found;
    }
  }
  return undefined;
}

export function registerRunCommand(program: Command): void {
  program
    .command('run <collection>')
    .description('Run all requests in a collection')
    .option('-e, --env <n>', 'Use named environment (overrides active env)')
    .option('-f, --folder <name>', 'Run only requests inside a named folder')
    .option('-d, --delay <ms>', 'Delay between requests in ms', '0')
    .option('-n, --iterations <n>', 'Number of iterations', '1')
    .option('-v, --verbose', 'Show full request/response for each run')
    .option('--bail', 'Stop on first failure')
    .option('--no-report', 'Skip saving the run report')
    .option('--output <file>', 'Save report JSON to file')
    .option('--json', 'Output raw JSON report (for piping to jq etc.)')
    .action(async (collectionName: string, opts) => {
      const collection = getCollectionByName(collectionName) ?? getCollection(collectionName);
      if (!collection) {
        printError(`Collection "${collectionName}" not found`);
        return;
      }

      const envVars = loadEnvVars(opts.env);
      const env = opts.env
        ? getEnvironmentByName(opts.env)
        : undefined;

      // Resolve which items to run (optionally filtered by --folder)
      let itemsToRun: CollectionItem[];
      if (opts.folder) {
        const folder = findFolder(collection.items, opts.folder);
        if (!folder) {
          printError(`Folder "${opts.folder}" not found in collection "${collection.name}"`);
          return;
        }
        itemsToRun = flattenItems(folder.items);
        if (!opts.json) console.log(chalk.gray(` Running folder: ${folder.name} (${itemsToRun.length} requests)\n`));
      } else {
        itemsToRun = flattenItems(collection.items);
      }

      const delay = parseInt(opts.delay, 10);
      const iterations = parseInt(opts.iterations, 10);

      const allResults: ExecutionResult[] = [];
      let failed = false;

      for (let iter = 0; iter < iterations; iter++) {
        if (iterations > 1) {
          console.log(chalk.gray(`\n── Iteration ${iter + 1} / ${iterations} ──`));
        }

        for (const ci of itemsToRun) {
          const builtins = getBuiltinVars();
          const resolved = resolveRequest(
            ci.request,
            envVars,
            collection.variables,
            builtins
          );

          const spinner = opts.json ? null : ora({
            text: chalk.gray(`${resolved.method} ${resolved.name ?? resolved.url}`),
            color: 'blue',
          }).start();

          const result = await executeRequest(resolved);
          if (spinner) spinner.stop();

          // Run declarative assertions
          if (result.response && ci.assertions.length) {
            result.tests = runAllAssertions(ci.assertions, result.response);
          }

          // Run test scripts
          if (result.response && resolved.testScript) {
            const scriptResults = runTestScript(resolved.testScript, result.response, envVars);
            result.tests = [...result.tests, ...scriptResults];
          }

          if (!opts.json) {
            printResultLine(ci.name ?? resolved.url, result);
            if (opts.verbose) {
              printResponse(result, false);
              if (result.tests.length) printTestResults(result.tests);
            }
          }

          allResults.push(result);

          // Bail check
          const anyFailed =
            result.error ||
            !result.response ||
            result.tests.some(t => !t.passed);

          if (anyFailed) {
            failed = true;
            if (opts.bail) {
              console.log(chalk.red('\n Stopping due to failure (--bail)'));
              break;
            }
          }

          // Delay
          if (delay > 0 && itemsToRun.indexOf(ci) < itemsToRun.length - 1) {
            await sleep(delay);
          }
        }

        if (failed && opts.bail) break;
      }

      // Build report
      const startedAt = new Date(Date.now() - allResults.reduce((s, r) => s + r.timings.total, 0)).toISOString();
      const finishedAt = now();
      const totalDuration = allResults.reduce((s, r) => s + r.timings.total, 0);
      const totalTests = allResults.reduce((s, r) => s + r.tests.length, 0);
      const passedTests = allResults.reduce((s, r) => s + r.tests.filter(t => t.passed).length, 0);

      const report: RunReport = {
        id: newId(),
        collectionId: collection.id,
        collectionName: collection.name,
        environmentId: env?.id,
        environmentName: env?.name,
        startedAt,
        finishedAt,
        duration: totalDuration,
        results: allResults,
        summary: {
          total: allResults.length,
          passed: allResults.filter(r => r.response && !r.error).length,
          failed: allResults.filter(r => r.error || !r.response).length,
          errors: allResults.filter(r => r.error).length,
          totalTests,
          passedTests,
          failedTests: totalTests - passedTests,
        },
      };

      if (opts.json) {
        process.stdout.write(JSON.stringify(report, null, 2) + '\n');
      } else {
        printRunReport(report);
      }

      if (opts.report !== false) {
        saveReport(report);
      }

      if (opts.output) {
        const fs = await import('fs');
        fs.writeFileSync(opts.output, JSON.stringify(report, null, 2), 'utf-8');
        if (!opts.json) console.log(chalk.gray(` Report saved to ${opts.output}\n`));
      }

      // Exit code for CI
      if (failed || report.summary.failedTests > 0) {
        process.exitCode = 1;
      }
    });
}

function printResultLine(name: string, result: ExecutionResult): void {
  const { response, error, tests, timings } = result;
  const timeStr = chalk.gray(`${timings.total}ms`);
  const testStr = tests.length
    ? tests.every(t => t.passed)
      ? chalk.green(` [${tests.length} tests]`)
      : chalk.red(` [${tests.filter(t => t.passed).length}/${tests.length} tests]`)
    : '';

  if (error || !response) {
    console.log(` ${chalk.red('✗')} ${chalk.white(name)} ${chalk.red(error ?? 'no response')} ${timeStr}`);
  } else {
    const statusStr = response.status >= 400
      ? chalk.red(String(response.status))
      : chalk.green(String(response.status));
    console.log(` ${chalk.green('✓')} ${chalk.white(name)} ${statusStr} ${timeStr}${testStr}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

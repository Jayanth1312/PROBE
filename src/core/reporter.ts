import chalk from 'chalk';
import { table } from 'table';
import {
  ApiRequest,
  ApiResponse,
  ExecutionResult,
  RunReport,
  TestResult,
} from '../types';

// ─── COLORS & SYMBOLS ────────────────────────────────────────────────────────

const sym = {
  pass: chalk.green('✓'),
  fail: chalk.red('✗'),
  warn: chalk.yellow('⚠'),
  info: chalk.blue('ℹ'),
  arrow: chalk.gray('→'),
  dot: chalk.gray('·'),
};

function statusColor(status: number): string {
  if (status >= 500) return chalk.red(String(status));
  if (status >= 400) return chalk.yellow(String(status));
  if (status >= 300) return chalk.cyan(String(status));
  if (status >= 200) return chalk.green(String(status));
  return chalk.gray(String(status));
}

function methodColor(method: string): string {
  const colors: Record<string, (s: string) => string> = {
    GET: chalk.green,
    POST: chalk.blue,
    PUT: chalk.yellow,
    PATCH: chalk.cyan,
    DELETE: chalk.red,
    HEAD: chalk.magenta,
    OPTIONS: chalk.gray,
  };
  return (colors[method] ?? chalk.white)(method.padEnd(7));
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ─── REQUEST SUMMARY ─────────────────────────────────────────────────────────

export function printRequestSummary(request: ApiRequest): void {
  console.log('');
  console.log(
    chalk.bold(' Request ') +
    chalk.gray('─'.repeat(50))
  );
  console.log(` ${methodColor(request.method)} ${chalk.white(request.url)}`);

  if (Object.keys(request.headers).length) {
    console.log(chalk.gray('\n Headers:'));
    for (const [k, v] of Object.entries(request.headers)) {
      console.log(`   ${chalk.cyan(k)}: ${v}`);
    }
  }

  if (Object.keys(request.params).length) {
    console.log(chalk.gray('\n Query params:'));
    for (const [k, v] of Object.entries(request.params)) {
      console.log(`   ${chalk.cyan(k)}: ${v}`);
    }
  }

  if (request.body.type !== 'none' && request.body.type !== undefined) {
    console.log(chalk.gray(`\n Body (${request.body.type}):`));
    if (request.body.json) {
      console.log('   ' + JSON.stringify(request.body.json, null, 2).replace(/\n/g, '\n   '));
    } else if (request.body.raw) {
      console.log('   ' + request.body.raw.slice(0, 500));
    }
  }
}

// ─── RESPONSE DISPLAY ────────────────────────────────────────────────────────

export function printResponse(result: ExecutionResult, verbose = false): void {
  const { response, error } = result;

  console.log('');
  console.log(
    chalk.bold(' Response ') +
    chalk.gray('─'.repeat(49))
  );

  if (error || !response) {
    console.log(` ${sym.fail} ${chalk.red(error ?? 'No response received')}`);
    return;
  }

  // Status line
  const timeLabel = chalk.gray(`${response.time}ms`);
  const sizeStr = chalk.gray(sizeLabel(response.size));
  console.log(
    ` ${statusColor(response.status)} ${chalk.gray(response.statusText)}  ${timeLabel}  ${sizeStr}`
  );

  // Headers (verbose only)
  if (verbose) {
    console.log(chalk.gray('\n Response headers:'));
    for (const [k, v] of Object.entries(response.headers)) {
      console.log(`   ${chalk.cyan(k)}: ${v}`);
    }
  }

  // Body
  console.log(chalk.gray('\n Body:'));
  printBody(response);
}

function printBody(response: ApiResponse): void {
  const ct = response.headers['content-type'] ?? '';

  if (ct.includes('application/json') || typeof response.body === 'object') {
    const formatted = JSON.stringify(response.body, null, 2);
    const lines = formatted.split('\n');
    const preview = lines.slice(0, 50).join('\n');
    console.log(colorizeJson(preview));
    if (lines.length > 50) {
      console.log(chalk.gray(`  ... and ${lines.length - 50} more lines`));
    }
  } else {
    const text = String(response.rawBody ?? '');
    console.log(chalk.white(text.slice(0, 2000)));
    if (text.length > 2000) {
      console.log(chalk.gray(`  ... truncated (${sizeLabel(text.length)})`));
    }
  }
}

function colorizeJson(json: string): string {
  return json
    .replace(/"([^"]+)":/g, (_, k) => chalk.cyan(`"${k}"`) + ':')
    .replace(/: "([^"]*)"/g, (_, v) => ': ' + chalk.green(`"${v}"`))
    .replace(/: (\d+\.?\d*)/g, (_, n) => ': ' + chalk.yellow(n))
    .replace(/: (true|false)/g, (_, b) => ': ' + chalk.magenta(b))
    .replace(/: (null)/g, (_, n) => ': ' + chalk.gray(n));
}

// ─── TEST RESULTS ────────────────────────────────────────────────────────────

export function printTestResults(tests: TestResult[]): void {
  if (!tests.length) return;

  console.log('');
  console.log(
    chalk.bold(' Tests ') +
    chalk.gray('─'.repeat(52))
  );

  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    if (t.passed) {
      passed++;
      console.log(` ${sym.pass} ${chalk.white(t.name)}`);
    } else {
      failed++;
      console.log(` ${sym.fail} ${chalk.white(t.name)}`);
      if (t.error) console.log(`   ${chalk.red(t.error)}`);
      if (t.actual !== undefined) {
        console.log(`   ${chalk.gray('actual:')} ${chalk.yellow(JSON.stringify(t.actual))}`);
        console.log(`   ${chalk.gray('expected:')} ${chalk.cyan(JSON.stringify(t.expected))}`);
      }
    }
  }

  console.log('');
  const summary = `${passed} passed, ${failed} failed`;
  console.log(
    ` ${failed ? chalk.red(summary) : chalk.green(summary)}`
  );
}

// ─── RUN REPORT ──────────────────────────────────────────────────────────────

export function printRunReport(report: RunReport): void {
  const { summary } = report;
  const duration = `${(report.duration / 1000).toFixed(2)}s`;

  console.log('');
  console.log(chalk.bold.white('═'.repeat(60)));
  console.log(chalk.bold.white(` Run: ${report.collectionName}`));
  if (report.environmentName) {
    console.log(chalk.gray(` Environment: ${report.environmentName}`));
  }
  console.log(chalk.gray(` Duration: ${duration}`));
  console.log(chalk.bold.white('═'.repeat(60)));

  // Per-request results
  const tableData: string[][] = [
    [
      chalk.gray('Name'),
      chalk.gray('Method'),
      chalk.gray('Status'),
      chalk.gray('Time'),
      chalk.gray('Tests'),
    ],
  ];

  for (const result of report.results) {
    const { request, response, error, tests } = result;
    const passed = tests.filter(t => t.passed).length;
    const total = tests.length;
    const testSummary = total
      ? `${passed}/${total}`
      : chalk.gray('—');

    tableData.push([
      request.name ?? request.url.slice(0, 40),
      methodColor(request.method),
      response ? statusColor(response.status) : chalk.red('ERR'),
      response ? `${response.time}ms` : chalk.red(error ?? '—'),
      passed === total && total > 0
        ? chalk.green(testSummary)
        : chalk.red(testSummary),
    ]);
  }

  console.log(table(tableData, {
    border: {
      topBody: '─', topJoin: '┬', topLeft: '┌', topRight: '┐',
      bottomBody: '─', bottomJoin: '┴', bottomLeft: '└', bottomRight: '┘',
      bodyLeft: '│', bodyRight: '│', bodyJoin: '│',
      joinBody: '─', joinLeft: '├', joinRight: '┤', joinJoin: '┼',
    },
    drawHorizontalLine: (i) => i <= 1,
  }));

  // Summary
  console.log('');
  const reqPassed = report.results.filter(r => r.response && !r.error).length;
  console.log(chalk.bold(' Summary'));
  console.log(
    ` Requests: ${chalk.green(reqPassed + ' passed')}, ${chalk.red(
      (summary.total - reqPassed) + ' failed'
    )} of ${summary.total} total`
  );
  console.log(
    ` Tests:    ${chalk.green(summary.passedTests + ' passed')}, ${chalk.red(
      summary.failedTests + ' failed'
    )} of ${summary.totalTests} total`
  );

  const allGood = reqPassed === summary.total && summary.failedTests === 0;
  console.log('');
  console.log(
    allGood
      ? chalk.green.bold(' ✓ All checks passed')
      : chalk.red.bold(' ✗ Some checks failed')
  );
  console.log('');
}

// ─── COLLECTION LIST ─────────────────────────────────────────────────────────

export function printTable(headers: string[], rows: string[][]): void {
  const data = [headers.map(h => chalk.bold.gray(h)), ...rows];
  console.log(table(data, {
    border: {
      topBody: '─', topJoin: '┬', topLeft: '┌', topRight: '┐',
      bottomBody: '─', bottomJoin: '┴', bottomLeft: '└', bottomRight: '┘',
      bodyLeft: '│', bodyRight: '│', bodyJoin: '│',
      joinBody: '─', joinLeft: '├', joinRight: '┤', joinJoin: '┼',
    },
    drawHorizontalLine: (i) => i <= 1,
  }));
}

export function printError(msg: string): void {
  console.error(chalk.red(`\n Error: ${msg}\n`));
}

export function printSuccess(msg: string): void {
  console.log(chalk.green(`\n ✓ ${msg}\n`));
}

export function printInfo(msg: string): void {
  console.log(chalk.blue(`\n ℹ ${msg}\n`));
}

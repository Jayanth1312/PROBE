import { Command } from "commander";
import fs from "fs";
import chalk from "chalk";
import { getCollectionByName, getCollection } from "../storage";
import { executeRequest } from "../core/executor";
import { runAllAssertions, runTestScript } from "../core/assertions";
import { loadEnvVars, resolveRequest, getBuiltinVars } from "../core/variables";
import { CollectionItem } from "../types";

export function registerWatchCommand(program: Command): void {
  program
    .command("watch <collection>")
    .description("Re-run a collection on interval or file change")
    .option("-e, --env <n>", "Environment name")
    .option("-i, --interval <seconds>", "Re-run interval in seconds", "10")
    .option(
      "-f, --file <path>",
      "Watch a file — re-run on change (e.g. openapi.yaml)",
    )
    .option("--bail", "Stop watching after first failure")
    .action(async (collectionName: string, opts) => {
      const interval = parseInt(opts.interval, 10) * 1000;

      console.log(chalk.bold.cyan("\n probe watch"));
      console.log(chalk.gray(` Collection: ${collectionName}`));
      if (opts.file) {
        console.log(chalk.gray(` Watching file: ${opts.file}`));
      } else {
        console.log(chalk.gray(` Interval: ${opts.interval}s`));
      }
      console.log(chalk.gray(" Press Ctrl+C to stop\n"));

      let lastMtime =
        opts.file && fs.existsSync(opts.file)
          ? fs.statSync(opts.file).mtimeMs
          : 0;

      const runOnce = async (): Promise<boolean> => {
        const collection =
          getCollectionByName(collectionName) ?? getCollection(collectionName);
        if (!collection) {
          console.log(chalk.red(` Collection "${collectionName}" not found`));
          return false;
        }

        const envVars = loadEnvVars(opts.env);
        const timestamp = new Date().toLocaleTimeString();
        let allPassed = true;

        process.stdout.write(
          chalk.gray(
            `[${timestamp}] Running ${collection.items.length} requests...`,
          ),
        );

        const results: {
          name: string;
          ok: boolean;
          status?: number;
          time: number;
        }[] = [];

        for (const item of collection.items) {
          const ci = item as CollectionItem;
          const resolved = resolveRequest(
            ci.request,
            envVars,
            collection.variables,
            getBuiltinVars(),
          );
          const result = await executeRequest(resolved);

          let tests =
            ci.assertions.length && result.response
              ? runAllAssertions(ci.assertions, result.response)
              : [];
          if (result.response && resolved.testScript) {
            tests = [
              ...tests,
              ...runTestScript(resolved.testScript, result.response, envVars),
            ];
          }

          const ok =
            !result.error && !!result.response && tests.every((t) => t.passed);
          if (!ok) allPassed = false;

          results.push({
            name: ci.name,
            ok,
            status: result.response?.status,
            time: result.timings.total,
          });
        }

        // Inline summary
        process.stdout.clearLine?.(0);
        process.stdout.cursorTo?.(0);
        const passCount = results.filter((r) => r.ok).length;
        const failCount = results.filter((r) => !r.ok).length;

        if (allPassed) {
          console.log(
            chalk.green(
              `[${timestamp}] ✓ ${passCount}/${results.length} passed`,
            ) +
              chalk.gray(
                ` (${results.map((r) => r.time).reduce((a, b) => a + b, 0)}ms total)`,
              ),
          );
        } else {
          console.log(
            chalk.red(`[${timestamp}] ✗ ${failCount} failed`) +
              chalk.gray(`, ${passCount} passed`),
          );
          for (const r of results.filter((r) => !r.ok)) {
            console.log(
              chalk.red(`   ✗ ${r.name}`) + chalk.gray(` ${r.status ?? "ERR"}`),
            );
          }
        }

        return allPassed;
      };

      // First run immediately
      const firstResult = await runOnce();
      if (!firstResult && opts.bail) {
        console.log(chalk.red("\n Stopped: --bail on first failure"));
        process.exit(1);
      }

      if (opts.file) {
        // File watch mode
        const checkFile = async () => {
          if (!fs.existsSync(opts.file)) return;
          const mtime = fs.statSync(opts.file).mtimeMs;
          if (mtime !== lastMtime) {
            lastMtime = mtime;
            console.log(chalk.cyan(`\n File changed — re-running...`));
            const ok = await runOnce();
            if (!ok && opts.bail) {
              console.log(chalk.red("\n Stopped: --bail"));
              process.exit(1);
            }
          }
        };
        setInterval(checkFile, 500);
      } else {
        // Interval mode
        const tick = async () => {
          const ok = await runOnce();
          if (!ok && opts.bail) {
            console.log(chalk.red("\n Stopped: --bail"));
            process.exit(1);
          }
        };
        setInterval(tick, interval);
      }
    });
}

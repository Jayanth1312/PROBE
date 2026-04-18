import { Command } from "commander";
import chalk from "chalk";
import { getConfig, saveConfig, listReports, getReport } from "../storage";
import {
  printTable,
  printRunReport,
  printError,
  printSuccess,
  printInfo,
} from "../core/reporter";
import path from "path";
import os from "os";

export function registerConfigCommand(program: Command): void {
  const cfg = program
    .command("config")
    .description("View and update CLI configuration");

  cfg
    .command("show")
    .description("Show current configuration")
    .action(() => {
      const config = getConfig();
      console.log("");
      console.log(chalk.bold.white(" Configuration"));
      console.log(chalk.gray(" ─".repeat(30)));
      for (const [k, v] of Object.entries(config)) {
        console.log(` ${chalk.cyan(k)}: ${chalk.white(String(v ?? "—"))}`);
      }
      console.log("");
    });

  cfg
    .command("set <key> <value>")
    .description("Update a config value")
    .action((key: string, value: string) => {
      const validKeys = ["defaultTimeout", "followRedirects", "maxHistorySize"];
      if (!validKeys.includes(key)) {
        printError(
          `Unknown config key "${key}". Valid keys: ${validKeys.join(", ")}`,
        );
        return;
      }
      const parsed: Record<string, unknown> = {};
      if (key === "defaultTimeout" || key === "maxHistorySize") {
        parsed[key] = parseInt(value, 10);
      } else if (key === "followRedirects") {
        parsed[key] = value === "true";
      } else {
        parsed[key] = value;
      }
      saveConfig(parsed);
      printSuccess(`Updated ${key} = ${value}`);
    });

  cfg
    .command("path")
    .description("Show data directory path")
    .action(() => {
      console.log(chalk.white(path.join(os.homedir(), ".probe")));
    });
}

export function registerReportCommands(program: Command): void {
  const rep = program.command("report").description("View run reports");

  rep
    .command("list")
    .alias("ls")
    .description("List saved run reports")
    .option("-n, --limit <n>", "Max entries", "10")
    .action((opts) => {
      const reports = listReports().slice(0, parseInt(opts.limit, 10));

      if (!reports.length) {
        printInfo(
          "No reports yet. Run a collection with: probe run <collection>",
        );
        return;
      }

      printTable(
        ["ID", "Collection", "Status", "Requests", "Tests", "Duration"],
        reports.map((r) => {
          const allGood = r.summary.failed === 0 && r.summary.failedTests === 0;
          return [
            chalk.gray(r.id.slice(0, 8)),
            chalk.white(r.collectionName),
            allGood ? chalk.green("PASS") : chalk.red("FAIL"),
            `${r.summary.passed}/${r.summary.total}`,
            `${r.summary.passedTests}/${r.summary.totalTests}`,
            chalk.gray(`${(r.duration / 1000).toFixed(2)}s`),
          ];
        }),
      );
    });

  rep
    .command("show <id>")
    .description("Show full report details")
    .action((id: string) => {
      // Support partial ID match
      const reports = listReports();
      const report = reports.find((r) => r.id === id || r.id.startsWith(id));

      if (!report) {
        printError(`Report "${id}" not found`);
        return;
      }

      printRunReport(report);
    });
}

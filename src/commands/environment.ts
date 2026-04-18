import { Command } from "commander";
import chalk from "chalk";
import {
  listEnvironments,
  getEnvironment,
  getEnvironmentByName,
  saveEnvironment,
  deleteEnvironment,
  getConfig,
  saveConfig,
} from "../storage";
import {
  printTable,
  printError,
  printSuccess,
  printInfo,
} from "../core/reporter";
import { newId, now } from "../utils";
import { Environment, EnvVariable } from "../types";

export function registerEnvironmentCommands(program: Command): void {
  const env = program
    .command("env")
    .description("Manage environments and variables");

  // ─── LIST ─────────────────────────────────────────────────────────────────
  env
    .command("list")
    .alias("ls")
    .description("List all environments")
    .action(() => {
      const envs = listEnvironments();
      const config = getConfig();

      if (!envs.length) {
        printInfo("No environments yet. Create one with: probe env new <n>");
        return;
      }

      printTable(
        ["", "Name", "Variables", "Updated"],
        envs.map((e) => [
          e.name === config.activeEnvironment ||
          e.id === config.activeEnvironment
            ? chalk.green("●")
            : chalk.gray("○"),
          chalk.white(e.name),
          chalk.cyan(String(e.variables.filter((v) => v.enabled).length)),
          chalk.gray(new Date(e.updatedAt).toLocaleDateString()),
        ]),
      );
    });

  // ─── NEW ──────────────────────────────────────────────────────────────────
  env
    .command("new <n>")
    .description("Create a new environment")
    .action((name: string) => {
      const existing = getEnvironmentByName(name);
      if (existing) {
        printError(`Environment "${name}" already exists`);
        return;
      }

      const ts = now();
      const environment: Environment = {
        id: newId(),
        name,
        variables: [],
        createdAt: ts,
        updatedAt: ts,
      };
      saveEnvironment(environment);
      printSuccess(`Created environment "${name}"`);
    });

  // ─── SHOW ─────────────────────────────────────────────────────────────────
  env
    .command("show <n>")
    .description("Show variables in an environment")
    .option("--reveal", "Reveal secret values")
    .action((name: string, opts) => {
      const e = getEnvironmentByName(name) ?? getEnvironment(name);
      if (!e) {
        printError(`Environment "${name}" not found`);
        return;
      }

      if (!e.variables.length) {
        printInfo(
          `No variables in "${name}". Add with: probe env set <env> <key> <value>`,
        );
        return;
      }

      printTable(
        ["Key", "Value", "Type", "Enabled"],
        e.variables.map((v) => [
          chalk.cyan(v.key),
          v.type === "secret" && !opts.reveal
            ? chalk.gray("••••••••")
            : chalk.white(v.value),
          v.type === "secret" ? chalk.yellow("secret") : chalk.gray("text"),
          v.enabled ? chalk.green("yes") : chalk.red("no"),
        ]),
      );
    });

  // ─── SET ──────────────────────────────────────────────────────────────────
  env
    .command("set <envName> <key> <value>")
    .description("Set or update a variable")
    .option("--secret", "Mark as secret (masked in output)")
    .action((envName: string, key: string, value: string, opts) => {
      const e = getEnvironmentByName(envName) ?? getEnvironment(envName);
      if (!e) {
        printError(`Environment "${envName}" not found`);
        return;
      }

      const existing = e.variables.find((v) => v.key === key);
      if (existing) {
        existing.value = value;
        existing.type = opts.secret ? "secret" : existing.type;
      } else {
        const v: EnvVariable = {
          key,
          value,
          enabled: true,
          type: opts.secret ? "secret" : "text",
        };
        e.variables.push(v);
      }

      e.updatedAt = now();
      saveEnvironment(e);
      printSuccess(`Set ${key} in "${e.name}"`);
    });

  // ─── UNSET ────────────────────────────────────────────────────────────────
  env
    .command("unset <envName> <key>")
    .description("Remove a variable from an environment")
    .action((envName: string, key: string) => {
      const e = getEnvironmentByName(envName) ?? getEnvironment(envName);
      if (!e) {
        printError(`Environment "${envName}" not found`);
        return;
      }

      const before = e.variables.length;
      e.variables = e.variables.filter((v) => v.key !== key);
      if (e.variables.length === before) {
        printError(`Variable "${key}" not found`);
        return;
      }

      e.updatedAt = now();
      saveEnvironment(e);
      printSuccess(`Removed "${key}" from "${e.name}"`);
    });

  // ─── USE / ACTIVATE ───────────────────────────────────────────────────────
  env
    .command("use <n>")
    .description("Set the active environment")
    .action((name: string) => {
      const e = getEnvironmentByName(name) ?? getEnvironment(name);
      if (!e) {
        printError(`Environment "${name}" not found`);
        return;
      }

      saveConfig({ activeEnvironment: e.name });
      printSuccess(`Active environment set to "${e.name}"`);
    });

  // ─── DEACTIVATE ───────────────────────────────────────────────────────────
  env
    .command("clear")
    .description("Clear the active environment")
    .action(() => {
      saveConfig({ activeEnvironment: undefined });
      printSuccess("Active environment cleared");
    });

  // ─── DELETE ───────────────────────────────────────────────────────────────
  env
    .command("delete <n>")
    .alias("del")
    .description("Delete an environment")
    .action((name: string) => {
      const e = getEnvironmentByName(name) ?? getEnvironment(name);
      if (!e) {
        printError(`Environment "${name}" not found`);
        return;
      }
      deleteEnvironment(e.id);
      printSuccess(`Deleted environment "${name}"`);
    });

  // ─── DUPLICATE ────────────────────────────────────────────────────────────
  env
    .command("copy <source> <target>")
    .description("Duplicate an environment")
    .action((source: string, target: string) => {
      const src = getEnvironmentByName(source) ?? getEnvironment(source);
      if (!src) {
        printError(`Environment "${source}" not found`);
        return;
      }
      if (getEnvironmentByName(target)) {
        printError(`Environment "${target}" already exists`);
        return;
      }

      const ts = now();
      const copy: Environment = {
        ...src,
        id: newId(),
        name: target,
        createdAt: ts,
        updatedAt: ts,
      };
      saveEnvironment(copy);
      printSuccess(`Copied "${source}" → "${target}"`);
    });
}

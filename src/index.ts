#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import { ensureDataDir } from "./storage";
import { registerSendCommand } from "./commands/send";
import { registerCollectionCommands } from "./commands/collection";
import { registerEnvironmentCommands } from "./commands/environment";
import { registerRunCommand } from "./commands/run";
import { registerHistoryCommands } from "./commands/history";
import {
  registerConfigCommand,
  registerReportCommands,
} from "./commands/config";

ensureDataDir();

const program = new Command();

program
  .name("probe")
  .description(
    chalk.bold("probe") +
      chalk.gray(" — AI-powered API testing CLI\n") +
      chalk.gray(
        "  Like Postman, but in your terminal. AI features coming soon.",
      ),
  )
  .version("0.1.0", "-V, --version")
  .addHelpText(
    "after",
    `
${chalk.bold("Examples:")}
  ${chalk.cyan("probe send https://api.example.com/users")}          GET request
  ${chalk.cyan('probe send https://api.example.com/users -X POST -d \'{"name":"Alice"}\'')}
  ${chalk.cyan("probe collection new my-api")}                        Create collection
  ${chalk.cyan('probe collection add my-api https://api.example.com/users -n "List users"')}
  ${chalk.cyan("probe run my-api --env staging")}                     Run collection
  ${chalk.cyan("probe env new staging")}                              Create environment
  ${chalk.cyan("probe env set staging BASE_URL https://staging.api.com")}
  ${chalk.cyan("probe env use staging")}                              Activate environment
  ${chalk.cyan("probe history list")}                                 View request history

${chalk.bold("Auth examples:")}
  ${chalk.cyan("probe send /me --bearer <token>")}
  ${chalk.cyan("probe send /me --basic admin:secret")}
  ${chalk.cyan("probe send /me --apikey mykey --apikey-name X-API-Key")}

${chalk.bold("Variable interpolation:")}
  Use ${chalk.yellow("{{VARIABLE_NAME}}")} in URLs, headers, and body.
  Variables resolve from: active environment → collection vars → process.env
  Built-ins: ${chalk.yellow("{{$timestamp}}")} ${chalk.yellow("{{$guid}}")} ${chalk.yellow("{{$randomInt}}")} ${chalk.yellow("{{$randomEmail}}")}
`,
  );

registerSendCommand(program);
registerCollectionCommands(program);
registerEnvironmentCommands(program);
registerRunCommand(program);
registerHistoryCommands(program);
registerConfigCommand(program);
registerReportCommands(program);

// Quick shortcuts at top level
program
  .command("get <url>")
  .description("Quick GET request")
  .option("-H, --header <header...>", "Headers")
  .option("-e, --env <n>", "Environment")
  .option("-v, --verbose", "Verbose output")
  .action(async (url: string, opts) => {
    const { registerSendCommand: _ } = await import("./commands/send");
    const sub = new Command();
    registerSendCommand(sub);
    await sub.parseAsync(["send", url, ...process.argv.slice(3)], {
      from: "user",
    });
  });

program
  .command("post <url>")
  .description("Quick POST request")
  .option("-d, --data <body>", "Request body (JSON)")
  .option("-H, --header <header...>", "Headers")
  .option("-e, --env <n>", "Environment")
  .option("-v, --verbose", "Verbose output")
  .action(async (url: string, opts) => {
    const { registerSendCommand: _ } = await import("./commands/send");
    const sub = new Command();
    registerSendCommand(sub);
    await sub.parseAsync(
      ["send", url, "-X", "POST", ...process.argv.slice(3)],
      { from: "user" },
    );
  });

program.on("command:*", (args) => {
  console.error(chalk.red(`\n Unknown command: ${args[0]}`));
  console.log(chalk.gray(" Run `probe --help` to see available commands.\n"));
  process.exit(1);
});

program.parseAsync(process.argv).catch((err) => {
  console.error(chalk.red("\n Error:"), err.message);
  process.exit(1);
});

import { Command } from "commander";
import fs from "fs";
import chalk from "chalk";
import {
  listCollections,
  getCollection,
  getCollectionByName,
  saveCollection,
  deleteCollection,
} from "../storage";
import {
  printTable,
  printError,
  printSuccess,
  printInfo,
} from "../core/reporter";
import {
  buildRequest,
  exportAsPostman,
  importPostmanCollection,
  newId,
  now,
} from "../utils";
import {
  Collection,
  CollectionItem,
  CollectionFolder,
  HttpMethod,
  BodyType,
  AuthType,
} from "../types";

function isProbeCollection(raw: unknown): boolean {
  const c = raw as Record<string, unknown>;
  return (
    typeof c.name === "string" &&
    Array.isArray(c.items) &&
    c.variables !== null &&
    typeof c.variables === "object"
  );
}

function loadProbeCollection(c: Collection): Collection {
  // Re-ID on import so re-importing the same file doesn't silently collide
  return { ...c, id: newId(), updatedAt: now() };
}

function countRequests(items: (CollectionItem | CollectionFolder)[]): number {
  let count = 0;
  for (const item of items) {
    if ("request" in item) {
      count++;
    } else if ("items" in item) {
      count += countRequests((item as CollectionFolder).items);
    }
  }
  return count;
}

export function registerCollectionCommands(program: Command): void {
  const col = program
    .command("collection")
    .alias("col")
    .description("Manage request collections");

  // ─── LIST ─────────────────────────────────────────────────────────────────
  col
    .command("list")
    .alias("ls")
    .description("List all collections")
    .action(() => {
      const collections = listCollections();
      if (!collections.length) {
        printInfo(
          "No collections yet. Create one with: probe collection new <name>",
        );
        return;
      }
      printTable(
        ["Name", "Requests", "Description", "Updated"],
        collections.map((c) => [
          chalk.white(c.name),
          chalk.cyan(String(c.items.length)),
          chalk.gray(c.description ?? "—"),
          chalk.gray(new Date(c.updatedAt).toLocaleDateString()),
        ]),
      );
    });

  // ─── NEW ──────────────────────────────────────────────────────────────────
  col
    .command("new <name>")
    .description("Create a new empty collection")
    .option("-d, --description <desc>", "Collection description")
    .action((name: string, opts) => {
      const existing = getCollectionByName(name);
      if (existing) {
        printError(`Collection "${name}" already exists`);
        return;
      }
      const ts = now();
      const collection: Collection = {
        id: newId(),
        name,
        description: opts.description,
        version: "1.0.0",
        items: [],
        variables: {},
        createdAt: ts,
        updatedAt: ts,
      };
      saveCollection(collection);
      printSuccess(`Created collection "${name}" (id: ${collection.id})`);
    });

  // ─── SHOW ─────────────────────────────────────────────────────────────────
  col
    .command("show <name>")
    .description("Show requests in a collection")
    .action((name: string) => {
      const c = getCollectionByName(name) ?? getCollection(name);
      if (!c) {
        printError(`Collection "${name}" not found`);
        return;
      }

      console.log("");
      console.log(chalk.bold.white(` ${c.name}`));
      if (c.description) console.log(chalk.gray(` ${c.description}`));
      console.log(chalk.gray(` ${c.items.length} requests\n`));

      if (!c.items.length) {
        printInfo(
          "No requests yet. Add with: probe collection add <collection> <url>",
        );
        return;
      }

      printTable(
        ["#", "Name", "Method", "URL"],
        c.items.map((item, i) => {
          const ci = item as CollectionItem;
          return [
            chalk.gray(String(i + 1)),
            chalk.white(ci.name),
            methodChalk(ci.request.method),
            chalk.gray(ci.request.url),
          ];
        }),
      );
    });

  // ─── ADD ──────────────────────────────────────────────────────────────────
  col
    .command("add <collection> <url>")
    .description("Add a request to a collection")
    .option("-n, --name <n>", "Request name")
    .option("-X, --method <method>", "HTTP method", "GET")
    .option("-H, --header <header...>", "Headers (key:value)")
    .option("-d, --data <body>", "Request body")
    .option("--body-type <type>", "Body type: json|form|urlencoded|raw", "json")
    .option("--bearer <token>", "Bearer token auth")
    .option("--test <script>", "Test script")
    .action((collectionName: string, url: string, opts) => {
      const c =
        getCollectionByName(collectionName) ?? getCollection(collectionName);
      if (!c) {
        printError(`Collection "${collectionName}" not found`);
        return;
      }

      const headers: Record<string, string> = {};
      for (const h of opts.header ?? []) {
        const i = h.indexOf(":");
        if (i > 0) headers[h.slice(0, i).trim()] = h.slice(i + 1).trim();
      }

      const request = buildRequest({
        url,
        method: opts.method.toUpperCase() as HttpMethod,
        name: opts.name ?? url,
        headers,
        body: opts.data,
        bodyType: opts.bodyType as BodyType,
        authType: opts.bearer ? "bearer" : "none",
        authToken: opts.bearer,
        testScript: opts.test,
      });

      const item: CollectionItem = {
        id: newId(),
        name: opts.name ?? url,
        request,
        assertions: [],
      };

      c.items.push(item);
      c.updatedAt = now();
      saveCollection(c);
      printSuccess(`Added "${item.name}" to "${c.name}"`);
    });

  // ─── REMOVE ───────────────────────────────────────────────────────────────
  col
    .command("remove <collection> <requestName>")
    .alias("rm")
    .description("Remove a request from a collection")
    .action((collectionName: string, requestName: string) => {
      const c =
        getCollectionByName(collectionName) ?? getCollection(collectionName);
      if (!c) {
        printError(`Collection "${collectionName}" not found`);
        return;
      }

      const before = c.items.length;
      c.items = c.items.filter((i) => {
        const ci = i as CollectionItem;
        return ci.name.toLowerCase() !== requestName.toLowerCase();
      });

      if (c.items.length === before) {
        printError(`Request "${requestName}" not found in "${collectionName}"`);
        return;
      }

      c.updatedAt = now();
      saveCollection(c);
      printSuccess(`Removed "${requestName}" from "${c.name}"`);
    });

  // ─── DELETE COLLECTION ────────────────────────────────────────────────────
  col
    .command("delete <name>")
    .alias("del")
    .description("Delete a collection")
    .action((name: string) => {
      const c = getCollectionByName(name) ?? getCollection(name);
      if (!c) {
        printError(`Collection "${name}" not found`);
        return;
      }
      deleteCollection(c.id);
      printSuccess(`Deleted collection "${name}"`);
    });

  // ─── EXPORT ───────────────────────────────────────────────────────────────
  col
    .command("export <name> [outputFile]")
    .description("Export collection to Postman-compatible JSON")
    .action((name: string, outputFile?: string) => {
      const c = getCollectionByName(name) ?? getCollection(name);
      if (!c) {
        printError(`Collection "${name}" not found`);
        return;
      }

      const exported = exportAsPostman(c);
      const json = JSON.stringify(exported, null, 2);

      if (outputFile) {
        fs.writeFileSync(outputFile, json, "utf-8");
        printSuccess(`Exported to ${outputFile}`);
      } else {
        console.log(json);
      }
    });

  // ─── IMPORT ───────────────────────────────────────────────────────────────
  col
    .command("import <file>")
    .description("Import a probe collection JSON file (or Postman v2.1)")
    .option("--overwrite", "Overwrite existing collection with same name")
    .action((file: string, opts) => {
      if (!fs.existsSync(file)) {
        printError(`File not found: ${file}`);
        return;
      }

      let raw: unknown;
      try {
        raw = JSON.parse(fs.readFileSync(file, "utf-8"));
      } catch (e) {
        printError(
          `Failed to parse JSON: ${e instanceof Error ? e.message : String(e)}`,
        );
        return;
      }

      // Try native probe format first (has items[] + name + variables)
      let collection: Collection | null = isProbeCollection(raw)
        ? loadProbeCollection(raw as Collection)
        : importPostmanCollection(raw);

      if (!collection) {
        printError(
          "Failed to parse collection. File must be a probe collection JSON or Postman v2.1 format.",
        );
        return;
      }

      if (!opts.overwrite) {
        const existing = getCollectionByName(collection.name);
        if (existing) {
          printError(
            `Collection "${collection.name}" already exists. Use --overwrite to replace it.`,
          );
          return;
        }
      }

      const totalRequests = countRequests(collection.items);
      saveCollection(collection);
      printSuccess(
        `Imported "${collection.name}" — ${totalRequests} requests`,
      );
    });

  // ─── FOLDER ───────────────────────────────────────────────────────────────
  const folder = col
    .command("folder")
    .description("Manage collection folders");

  folder
    .command("create <collection> <folderName>")
    .description("Create a new folder in a collection")
    .option("-d, --description <desc>", "Folder description")
    .action((collectionName: string, folderName: string, opts) => {
      const c =
        getCollectionByName(collectionName) ?? getCollection(collectionName);
      if (!c) {
        printError(`Collection "${collectionName}" not found`);
        return;
      }

      const newFolder: CollectionFolder = {
        id: newId(),
        name: folderName,
        items: [],
        description: opts.description,
      };

      c.items.push(newFolder);
      c.updatedAt = now();
      saveCollection(c);
      printSuccess(`Created folder "${folderName}" in "${c.name}"`);
    });

  folder
    .command("add <collection> <folderName> <url>")
    .description("Add a request to a folder")
    .option("-n, --name <n>", "Request name")
    .option("-X, --method <method>", "HTTP method", "GET")
    .option("-H, --header <header...>", "Headers (key:value)")
    .option("-d, --data <body>", "Request body")
    .option("--body-type <type>", "Body type: json|form|urlencoded|raw", "json")
    .option("--bearer <token>", "Bearer token auth")
    .option("--test <script>", "Test script")
    .action((collectionName: string, folderName: string, url: string, opts) => {
      const c =
        getCollectionByName(collectionName) ?? getCollection(collectionName);
      if (!c) {
        printError(`Collection "${collectionName}" not found`);
        return;
      }

      const folder = c.items.find(
        (item) =>
          (item as CollectionFolder).name?.toLowerCase() ===
          folderName.toLowerCase() && "items" in item,
      ) as CollectionFolder | undefined;

      if (!folder) {
        printError(`Folder "${folderName}" not found in "${collectionName}"`);
        return;
      }

      const headers: Record<string, string> = {};
      for (const h of opts.header ?? []) {
        const i = h.indexOf(":");
        if (i > 0) headers[h.slice(0, i).trim()] = h.slice(i + 1).trim();
      }

      const request = buildRequest({
        url,
        method: opts.method.toUpperCase() as HttpMethod,
        name: opts.name ?? url,
        headers,
        body: opts.data,
        bodyType: opts.bodyType as BodyType,
        authType: opts.bearer ? "bearer" : "none",
        authToken: opts.bearer,
        testScript: opts.test,
      });

      const item: CollectionItem = {
        id: newId(),
        name: opts.name ?? url,
        request,
        assertions: [],
      };

      folder.items.push(item);
      c.updatedAt = now();
      saveCollection(c);
      printSuccess(`Added "${item.name}" to folder "${folderName}"`);
    });

  // ─── SET VARIABLE ─────────────────────────────────────────────────────────
  col
    .command("var <collection> <key> <value>")
    .description("Set a collection-level variable")
    .action((name: string, key: string, value: string) => {
      const c = getCollectionByName(name) ?? getCollection(name);
      if (!c) {
        printError(`Collection "${name}" not found`);
        return;
      }
      c.variables[key] = value;
      c.updatedAt = now();
      saveCollection(c);
      printSuccess(`Set variable ${key} in "${c.name}"`);
    });
}

function methodChalk(method: string): string {
  const map: Record<string, (s: string) => string> = {
    GET: chalk.green,
    POST: chalk.blue,
    PUT: chalk.yellow,
    PATCH: chalk.cyan,
    DELETE: chalk.red,
    HEAD: chalk.magenta,
  };
  return (map[method] ?? chalk.white)(method);
}

import { Command } from "commander";
import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import chalk from "chalk";
import { Collection, CollectionItem, ApiRequest, HttpMethod } from "../types";
import { saveCollection, getCollectionByName } from "../storage";
import { printError, printSuccess, printInfo } from "../core/reporter";
import { newId, now } from "../utils";

// ─── OPENAPI TYPES (minimal) ─────────────────────────────────────────────────

interface OASchema {
  type?: string;
  format?: string;
  example?: unknown;
  default?: unknown;
  enum?: unknown[];
  properties?: Record<string, OASchema>;
  items?: OASchema;
  required?: string[];
  $ref?: string;
}

interface OAParameter {
  name: string;
  in: "query" | "path" | "header" | "cookie";
  required?: boolean;
  schema?: OASchema;
  example?: unknown;
}

interface OARequestBody {
  required?: boolean;
  content?: Record<string, { schema?: OASchema; example?: unknown }>;
}

interface OAOperation {
  operationId?: string;
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: OAParameter[];
  requestBody?: OARequestBody;
  security?: Record<string, string[]>[];
}

interface OAPath {
  get?: OAOperation;
  post?: OAOperation;
  put?: OAOperation;
  patch?: OAOperation;
  delete?: OAOperation;
  head?: OAOperation;
  options?: OAOperation;
  parameters?: OAParameter[];
}

interface OASpec {
  openapi?: string;
  info?: { title?: string; description?: string; version?: string };
  servers?: { url: string; description?: string }[];
  paths?: Record<string, OAPath>;
  components?: {
    schemas?: Record<string, OASchema>;
    securitySchemes?: Record<string, unknown>;
  };
}

// ─── SCHEMA TO EXAMPLE VALUE ─────────────────────────────────────────────────

function schemaToExample(
  schema: OASchema | undefined,
  components: OASpec["components"],
  depth = 0,
): unknown {
  if (!schema || depth > 4) return null;

  if (schema.$ref) {
    const refName = schema.$ref.split("/").pop() ?? "";
    const refSchema = components?.schemas?.[refName];
    return refSchema ? schemaToExample(refSchema, components, depth + 1) : null;
  }

  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum?.length) return schema.enum[0];

  switch (schema.type) {
    case "string":
      if (schema.format === "email") return "user@example.com";
      if (schema.format === "date") return "2024-01-15";
      if (schema.format === "date-time") return "2024-01-15T10:30:00Z";
      if (schema.format === "uuid") return "{{$guid}}";
      if (schema.format === "uri") return "https://example.com";
      return "string";
    case "integer":
    case "number":
      return schema.format === "float" ? 1.5 : 1;
    case "boolean":
      return true;
    case "array":
      return schema.items
        ? [schemaToExample(schema.items, components, depth + 1)]
        : [];
    case "object": {
      if (!schema.properties) return {};
      const obj: Record<string, unknown> = {};
      for (const [key, prop] of Object.entries(schema.properties)) {
        obj[key] = schemaToExample(prop, components, depth + 1);
      }
      return obj;
    }
    default:
      return null;
  }
}

// ─── PATH PARAM FILLER ───────────────────────────────────────────────────────

function fillPathParams(urlPath: string, params: OAParameter[]): string {
  let result = urlPath;
  for (const p of params) {
    if (p.in === "path") {
      const value =
        p.example !== undefined
          ? String(p.example)
          : p.schema?.example !== undefined
            ? String(p.schema.example)
            : `{{${p.name}}}`;
      result = result.replace(`{${p.name}}`, value);
    }
  }
  return result;
}

// ─── OPERATION → COLLECTION ITEM ─────────────────────────────────────────────

function operationToItem(
  method: HttpMethod,
  urlPath: string,
  operation: OAOperation,
  pathParams: OAParameter[],
  baseUrl: string,
  components: OASpec["components"],
): CollectionItem {
  const allParams = [...(pathParams ?? []), ...(operation.parameters ?? [])];

  const filledPath = fillPathParams(urlPath, allParams);
  const url = `${baseUrl}${filledPath}`;

  const headers: Record<string, string> = {};
  const params: Record<string, string> = {};

  for (const p of allParams) {
    if (p.in === "header") {
      headers[p.name] =
        p.example !== undefined ? String(p.example) : `{{${p.name}}}`;
    }
    if (p.in === "query") {
      params[p.name] =
        p.example !== undefined ? String(p.example) : `{{${p.name}}}`;
    }
  }

  // Request body
  let bodyType: ApiRequest["body"]["type"] = "none";
  let bodyJson: Record<string, unknown> | undefined;
  let bodyRaw: string | undefined;

  if (operation.requestBody?.content) {
    const ct = Object.keys(operation.requestBody.content)[0] ?? "";
    const contentObj = operation.requestBody.content[ct];

    if (ct.includes("json")) {
      bodyType = "json";
      if (contentObj?.example) {
        bodyJson = contentObj.example as Record<string, unknown>;
      } else if (contentObj?.schema) {
        const example = schemaToExample(contentObj.schema, components);
        bodyJson = example as Record<string, unknown>;
      }
    } else if (ct.includes("form")) {
      bodyType = "urlencoded";
    } else {
      bodyType = "raw";
      bodyRaw = "";
    }
  }

  const name =
    operation.summary ?? operation.operationId ?? `${method} ${urlPath}`;

  const request: ApiRequest = {
    id: newId(),
    name,
    method,
    url,
    headers,
    params,
    auth: { type: "none" },
    body: {
      type: bodyType,
      json: bodyJson,
      raw: bodyRaw,
    },
    timeout: 30000,
  };

  return {
    id: newId(),
    name,
    description: operation.description ?? operation.summary,
    request,
    assertions: [],
  };
}

// ─── MAIN IMPORT ─────────────────────────────────────────────────────────────

export function importOpenApiSpec(
  spec: OASpec,
  collectionName?: string,
  baseUrlOverride?: string,
): Collection {
  const baseUrl =
    baseUrlOverride ?? spec.servers?.[0]?.url?.replace(/\/$/, "") ?? "";

  const name = collectionName ?? spec.info?.title ?? "Imported API";
  const items: CollectionItem[] = [];
  const methods: HttpMethod[] = [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "HEAD",
    "OPTIONS",
  ];

  for (const [urlPath, pathObj] of Object.entries(spec.paths ?? {})) {
    const pathLevelParams = pathObj.parameters ?? [];

    for (const method of methods) {
      const opKey = method.toLowerCase() as keyof OAPath;
      const operation = pathObj[opKey] as OAOperation | undefined;
      if (!operation) continue;

      const item = operationToItem(
        method,
        urlPath,
        operation,
        pathLevelParams,
        baseUrl,
        spec.components,
      );
      items.push(item);
    }
  }

  const ts = now();
  return {
    id: newId(),
    name,
    description:
      spec.info?.description ??
      `Imported from OpenAPI ${spec.info?.version ?? ""}`,
    version: spec.info?.version ?? "1.0.0",
    items,
    variables: { BASE_URL: baseUrl },
    createdAt: ts,
    updatedAt: ts,
  };
}

// ─── CLI COMMAND ─────────────────────────────────────────────────────────────

export function registerImportCommand(program: Command): void {
  program
    .command("import <file>")
    .description("Import an OpenAPI 3.x spec (JSON or YAML) as a collection")
    .option("-n, --name <n>", "Override collection name")
    .option("--base-url <url>", "Override base URL from spec servers[]")
    .option("--overwrite", "Overwrite existing collection with same name")
    .action((file: string, opts) => {
      if (!fs.existsSync(file)) {
        printError(`File not found: ${file}`);
        return;
      }

      const ext = path.extname(file).toLowerCase();
      let raw: unknown;

      try {
        const content = fs.readFileSync(file, "utf-8");
        raw =
          ext === ".yaml" || ext === ".yml"
            ? yaml.load(content)
            : JSON.parse(content);
      } catch (e) {
        printError(
          `Failed to parse file: ${e instanceof Error ? e.message : String(e)}`,
        );
        return;
      }

      const spec = raw as OASpec;
      if (!spec.openapi && !(spec as Record<string, unknown>).swagger) {
        printError(
          "Does not appear to be an OpenAPI spec (missing openapi/swagger field)",
        );
        return;
      }

      const collection = importOpenApiSpec(spec, opts.name, opts.baseUrl);

      if (!opts.overwrite) {
        const existing = getCollectionByName(collection.name);
        if (existing) {
          printError(
            `Collection "${collection.name}" already exists. Use --overwrite to replace it.`,
          );
          return;
        }
      }

      saveCollection(collection);
      printSuccess(
        `Imported "${collection.name}" — ${collection.items.length} requests from ${Object.keys(spec.paths ?? {}).length} paths`,
      );
      printInfo(
        `Base URL: ${collection.variables["BASE_URL"] || "(none — set manually with: probe collection var <name> BASE_URL <url>)"}`,
      );
    });
}

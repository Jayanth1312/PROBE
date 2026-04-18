import fs from "fs";
import path from "path";
import os from "os";
import {
  Collection,
  Environment,
  HistoryEntry,
  AppConfig,
  RunReport,
} from "../types";

const DATA_DIR = path.join(os.homedir(), ".probe");

// ─── INIT ────────────────────────────────────────────────────────────────────

export function ensureDataDir(): void {
  const dirs = [
    DATA_DIR,
    path.join(DATA_DIR, "collections"),
    path.join(DATA_DIR, "environments"),
    path.join(DATA_DIR, "history"),
    path.join(DATA_DIR, "reports"),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function readJson<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
  } catch {
    return null;
  }
}

function writeJson(filePath: string, data: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

// ─── CONFIG ──────────────────────────────────────────────────────────────────

const CONFIG_PATH = path.join(DATA_DIR, "config.json");

const DEFAULT_CONFIG: AppConfig = {
  defaultTimeout: 30000,
  followRedirects: true,
  maxHistorySize: 500,
  dataDir: DATA_DIR,
};

export function getConfig(): AppConfig {
  return readJson<AppConfig>(CONFIG_PATH) ?? DEFAULT_CONFIG;
}

export function saveConfig(config: Partial<AppConfig>): void {
  const current = getConfig();
  writeJson(CONFIG_PATH, { ...current, ...config });
}

// ─── COLLECTIONS ─────────────────────────────────────────────────────────────

function collectionPath(id: string): string {
  return path.join(DATA_DIR, "collections", `${id}.json`);
}

export function listCollections(): Collection[] {
  const dir = path.join(DATA_DIR, "collections");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson<Collection>(path.join(dir, f)))
    .filter((c): c is Collection => c !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getCollection(id: string): Collection | null {
  return readJson<Collection>(collectionPath(id));
}

export function getCollectionByName(name: string): Collection | null {
  return (
    listCollections().find(
      (c) => c.name.toLowerCase() === name.toLowerCase(),
    ) ?? null
  );
}

export function saveCollection(collection: Collection): void {
  writeJson(collectionPath(collection.id), collection);
}

export function deleteCollection(id: string): boolean {
  const p = collectionPath(id);
  if (!fs.existsSync(p)) return false;
  fs.unlinkSync(p);
  return true;
}

// ─── ENVIRONMENTS ────────────────────────────────────────────────────────────

function envPath(id: string): string {
  return path.join(DATA_DIR, "environments", `${id}.json`);
}

export function listEnvironments(): Environment[] {
  const dir = path.join(DATA_DIR, "environments");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson<Environment>(path.join(dir, f)))
    .filter((e): e is Environment => e !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getEnvironment(id: string): Environment | null {
  return readJson<Environment>(envPath(id));
}

export function getEnvironmentByName(name: string): Environment | null {
  return (
    listEnvironments().find(
      (e) => e.name.toLowerCase() === name.toLowerCase(),
    ) ?? null
  );
}

export function saveEnvironment(env: Environment): void {
  writeJson(envPath(env.id), env);
}

export function deleteEnvironment(id: string): boolean {
  const p = envPath(id);
  if (!fs.existsSync(p)) return false;
  fs.unlinkSync(p);
  return true;
}

// ─── HISTORY ─────────────────────────────────────────────────────────────────

const HISTORY_PATH = path.join(DATA_DIR, "history", "history.json");

export function getHistory(): HistoryEntry[] {
  return readJson<HistoryEntry[]>(HISTORY_PATH) ?? [];
}

export function addToHistory(entry: HistoryEntry): void {
  const cfg = getConfig();
  const history = getHistory();
  history.unshift(entry);
  if (history.length > cfg.maxHistorySize) {
    history.splice(cfg.maxHistorySize);
  }
  writeJson(HISTORY_PATH, history);
}

export function clearHistory(): void {
  writeJson(HISTORY_PATH, []);
}

// ─── REPORTS ─────────────────────────────────────────────────────────────────

function reportPath(id: string): string {
  return path.join(DATA_DIR, "reports", `${id}.json`);
}

export function saveReport(report: RunReport): void {
  writeJson(reportPath(report.id), report);
}

export function listReports(): RunReport[] {
  const dir = path.join(DATA_DIR, "reports");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson<RunReport>(path.join(dir, f)))
    .filter((r): r is RunReport => r !== null)
    .sort(
      (a, b) =>
        new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );
}

export function getReport(id: string): RunReport | null {
  return readJson<RunReport>(reportPath(id));
}

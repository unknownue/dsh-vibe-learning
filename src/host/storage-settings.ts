import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import { defaultDataDir } from "./config";
import { messageOf } from "./http";
import type { RawConfig, ResolvedConfig } from "./types";

/** What the settings page shows: the effective directory and whether the UI may change it. */
export interface StorageSettingsView {
  dataDir: string;
  defaultDataDir: string;
  custom: boolean;
  writable: boolean;
}

/** What a migration did: how many files came across, and anything the old directory could not lose. */
export interface MigrationSummary {
  from: string;
  to: string;
  files: number;
  bytes: number;
  warning?: string;
}

export type StorageSettingsResult =
  | { ok: true; dataDir: string; migrated?: MigrationSummary }
  | { ok: false; error: string };

export interface StorageSettingsWriteOptions {
  /** Copy the current learning records into the new directory before switching (and then remove them from the old one). */
  migrate?: boolean;
}

export interface StorageSettingsApi {
  read(): StorageSettingsView;
  write(value: unknown, options?: StorageSettingsWriteOptions): Promise<StorageSettingsResult>;
}

/** Errors the settings page knows by code (other than `messageOf` of a plain fs error). */
class StorageError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** The config editor pair (`configEditor.edit(entry, …)`) when this composition offers it. */
function editorOf(ctx: any): { editor: any; entry: any } | null {
  const editor = typeof ctx?.get === "function" ? ctx.get("configEditor") : undefined;
  let entry = ctx?.fiber?.entry;
  if ((entry === undefined || entry === null) && editor !== undefined && editor !== null && typeof editor.entries === "function") {
    // 极少数组合里 fiber 上没挂 entry：从 configEditor 的条目表里按 bundle 行认回自己
    try {
      const rows = editor.entries() as Array<{ options?: { id?: string; name?: string } }>;
      entry = rows.find((row) => row?.options?.id === "vibe-learning" && row?.options?.name === "dsh-vibe-learning") ?? rows.find((row) => row?.options?.name === "dsh-vibe-learning");
    } catch {
      /* 认不回来就当没有 */
    }
  }
  if (editor === undefined || editor === null || typeof editor.edit !== "function" || entry === undefined || entry === null) return null;
  return { editor, entry };
}

/** Every regular file under `root`, as relative paths with sizes. Directories are implied. */
function listTree(root: string): Array<{ rel: string; size: number }> {
  const out: Array<{ rel: string; size: number }> = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel);
      else if (entry.isFile()) out.push({ rel, size: statSync(join(dir, entry.name)).size });
    }
  };
  walk(root, "");
  return out;
}

function copyTree(from: string, to: string): void {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      mkdirSync(target, { recursive: true });
      copyTree(source, target);
    } else if (entry.isFile()) {
      copyFileSync(source, target);
    }
  }
}

/**
 * Bring everything in `from` across to `to`.
 *
 * `to` must be empty (a half-populated target is never merged), must not sit inside `from`, and every
 * copied file is checked to exist with the same size before the caller is allowed to switch the config.
 * Copy first, switch, clean afterwards: a failure at any step leaves the old directory untouched.
 */
function migrateData(from: string, to: string): MigrationSummary {
  if (!existsSync(from)) return { from, to, files: 0, bytes: 0 };
  const rel = relative(resolve(from), resolve(to));
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) throw new StorageError("nested");
  if (readdirSync(to).length > 0) throw new StorageError("target-not-empty");
  const before = listTree(from);
  copyTree(from, to);
  for (const file of before) {
    const copied = join(to, file.rel);
    if (!existsSync(copied) || statSync(copied).size !== file.size) throw new StorageError("verify-failed");
  }
  return { from, to, files: before.length, bytes: before.reduce((total, file) => total + file.size, 0) };
}

/** After a successful switch: drop the migrated records from the old directory, keeping only its logs. */
function cleanOld(summary: MigrationSummary): void {
  try {
    for (const name of readdirSync(summary.from)) {
      if (/^server\.log(?:\.\d+)?$/.test(name)) continue;
      rmSync(join(summary.from, name), { recursive: true, force: true });
    }
  } catch (error) {
    summary.warning = messageOf(error);
  }
}

/** Is `child` strictly inside `parent` (so copying parent into child would recurse)? */
function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * The storage-location setting behind the DSH Settings page for Vibe Learning.
 *
 * The directory is the plugin row's `dataDir` config (empty means `$DSH_HOME/vibe-learning`).
 * Writes go through `configEditor.edit`, the documented way to change an ordinary field of
 * the active profile: it persists an override in the profile patch and restarts the plugin,
 * so the new directory is live as soon as the edit resolves. A value equal to the default
 * clears the override instead of pinning an identical path.
 *
 * With `migrate`, the current directory's records are copied to the new one, checked, and
 * only then does the config switch; afterwards the old directory is emptied down to its logs.
 */
export function createStorageSettings(ctx: any, raw: RawConfig, config: ResolvedConfig): StorageSettingsApi {
  const configured = (): string => (typeof raw.dataDir === "string" ? raw.dataDir.trim() : "");
  return {
    read(): StorageSettingsView {
      return {
        dataDir: config.dataDir,
        defaultDataDir: defaultDataDir(),
        custom: configured() !== "",
        writable: editorOf(ctx) !== null,
      };
    },
    async write(value: unknown, options?: StorageSettingsWriteOptions): Promise<StorageSettingsResult> {
      if (typeof value !== "string") return { ok: false, error: "bad-value" };
      let next = value.trim();
      if (next.length > 1000) return { ok: false, error: "too-long" };
      if (next !== "") {
        if (!isAbsolute(next)) return { ok: false, error: "not-absolute" };
        const resolved = resolve(next);
        next = resolved === resolve(defaultDataDir()) ? "" : resolved;
      }
      const destination = next === "" ? defaultDataDir() : next;
      // 迁移前先挡掉「新目录在旧目录里面」：那会把目录往自己里复制
      if (options?.migrate === true && resolve(destination) !== resolve(config.dataDir) && isInside(config.dataDir, destination)) {
        return { ok: false, error: "nested" };
      }
      // 确认那是一个能写的文件夹（不存在就建）；不行就把原因原样带回去给设置页
      try {
        mkdirSync(destination, { recursive: true });
        if (!statSync(destination).isDirectory()) return { ok: false, error: "not-a-directory" };
        accessSync(destination, constants.W_OK);
      } catch (error) {
        return { ok: false, error: messageOf(error) };
      }
      if (next === configured()) return { ok: true, dataDir: destination };
      const target = editorOf(ctx);
      if (target === null) return { ok: false, error: "unavailable" };
      let migrated: MigrationSummary | undefined;
      if (options?.migrate === true && resolve(destination) !== resolve(config.dataDir)) {
        try {
          migrated = migrateData(config.dataDir, destination);
        } catch (error) {
          return { ok: false, error: error instanceof StorageError ? error.code : messageOf(error) };
        }
      }
      try {
        await target.editor.edit(target.entry, (current: Record<string, unknown>) => ({ ...current, dataDir: next }));
      } catch (error) {
        return { ok: false, error: messageOf(error) };
      }
      if (migrated !== undefined) cleanOld(migrated);
      return migrated === undefined ? { ok: true, dataDir: destination } : { ok: true, dataDir: destination, migrated };
    },
  };
}

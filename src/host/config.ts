import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { RawConfig, ResolvedConfig } from "./types";

/** DSH home directory (`$DSH_HOME` or `~/.dsh`). */
export function dshHome(): string {
  const fromEnv = (process.env.DSH_HOME ?? "").trim();
  return fromEnv !== "" ? fromEnv : join(homedir(), ".dsh");
}

/**
 * The package root of this bundle.
 *
 * Walks up from the running module until `package.json` appears: the bundle is
 * loaded from `lib/index.js`, while tests and the verify scripts import
 * `lib/test/*.js` and `lib/pages.js`, which sit at a different depth.
 */
export function packageRoot(from: string = import.meta.url): string {
  let directory = fileURLToPath(new URL(".", from));
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(directory, "package.json"))) return directory;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new Error("dsh-vibe-learning: cannot locate the package root");
}

/** The runtime assets copied from upstream (`template.html`, `answer-spec.md`, `vendor/`). */
export function assetsDir(): string {
  return join(packageRoot(), "assets");
}

/** The default data directory: `$DSH_HOME/vibe-learning`. */
export function defaultDataDir(): string {
  return join(dshHome(), "vibe-learning");
}

/**
 * A small append-only log next to the learning data.
 *
 * The desktop shell keeps no host console, so a file is the only way to see why a
 * request failed. It rotates once at half a megabyte and never throws.
 */
export function createLogger(dataDir: string): (message: string) => void {
  const file = join(dataDir, "server.log");
  const MAX_BYTES = 512 * 1024;
  return (message: string): void => {
    const line = `${new Date().toISOString()} ${message}\n`;
    try {
      mkdirSync(dataDir, { recursive: true });
      if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`);
      appendFileSync(file, line, "utf8");
    } catch {
      /* logging must never break a request */
    }
    console.log(`[vibe-learning] ${message}`);
  };
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function positive(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

/** Apply defaults and clamp the row config. Unknown keys are ignored. */
export function resolveConfig(raw: RawConfig = {}): ResolvedConfig {
  const dataDir = text(raw.dataDir);
  return {
    provider: text(raw.provider),
    model: text(raw.model),
    reasoningEffort: text(raw.reasoningEffort),
    maxTokens: positive(raw.maxTokens, 12000, 512, 64000),
    timeoutMs: positive(raw.timeoutMs, 180_000, 5_000, 1_800_000),
    research: raw.research === "off" ? "off" : "web",
    loopbackOnly: raw.loopbackOnly !== false,
    tools: raw.tools !== false,
    promptSection: raw.promptSection !== false,
    dataDir: dataDir === "" ? defaultDataDir() : resolve(dataDir),
    embed: raw.embed === "window" ? "window" : "iframe",
  };
}

function normaliseAddress(value: string): string {
  const trimmed = value.trim().replace(/^\[|\]$/g, "");
  if (trimmed.startsWith("::ffff:")) return trimmed.slice(7);
  return trimmed;
}

/** Loopback peer: the fuse every route relies on before the composition fence. */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (address === undefined) return false;
  const value = normaliseAddress(address);
  return value === "127.0.0.1" || value === "::1" || value === "localhost" || value === "::ffff:127.0.0.1";
}

/** Loopback `Host` header, so a DNS-rebound page cannot reach the routes. */
export function isLoopbackHost(host: string | undefined): boolean {
  if (host === undefined) return false;
  const name = host.split(":")[0]?.trim().toLowerCase() ?? "";
  return name === "127.0.0.1" || name === "localhost" || name === "[::1]";
}

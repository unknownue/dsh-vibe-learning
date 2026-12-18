import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

import type { ModelSummary, QaDoc, TopicDoc, TopicSummary } from "./types";

export const COLS = ["qa"] as const;
export type Col = (typeof COLS)[number];

/** Document ids: the file name without `.json`. */
export const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
/** Project slugs: lowercase letters, digits, dashes. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const array = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Atomic write: a reader never sees a half-written document. */
export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(temporary, file);
}

export function mtimeOf(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

export function topicDir(dataDir: string, slug: string): string {
  return join(dataDir, slug);
}

export function topicFile(dataDir: string, slug: string): string {
  return join(topicDir(dataDir, slug), "topic.json");
}

export function readTopic(dataDir: string, slug: string): TopicDoc | null {
  if (!SLUG_RE.test(slug)) return null;
  return readJson<TopicDoc>(topicFile(dataDir, slug));
}

export function writeTopic(dataDir: string, slug: string, topic: TopicDoc): void {
  writeJson(topicFile(dataDir, slug), topic);
}

/** A fresh, unused project slug. */
export function newSlug(dataDir: string): string {
  for (;;) {
    const slug = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    if (!existsSync(topicDir(dataDir, slug))) return slug;
  }
}

/** Documents of one collection, oldest key order as on disk. */
export function listCol<T>(dataDir: string, slug: string, col: Col, orderBy?: string): Array<{ id: string; data: T }> {
  const directory = join(topicDir(dataDir, slug), "data", col);
  let names: string[] = [];
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }
  const docs = names
    .filter((name) => name.endsWith(".json"))
    .map((name) => ({ id: name.slice(0, -5), data: readJson<T>(join(directory, name)) }))
    .filter((doc): doc is { id: string; data: T } => doc.data !== null && typeof doc.data === "object");
  if (orderBy !== undefined && orderBy !== "") {
    const key = orderBy;
    docs.sort((left, right) =>
      String((left.data as Record<string, unknown>)[key] ?? "").localeCompare(String((right.data as Record<string, unknown>)[key] ?? "")),
    );
  }
  return docs;
}

/**
 * Map a `col/id` document path onto `data/<col>/<id>.json`.
 * Rejects anything that is not exactly `col/id` with a safe id, so a request can
 * never reach outside the project's data directory.
 */
export function docFile(dataDir: string, slug: string, docPath: string | null): string | null {
  const parts = String(docPath ?? "").split("/");
  if (parts.length !== 2) return null;
  const [col, id] = parts;
  if (!(COLS as readonly string[]).includes(col)) return null;
  if (!ID_RE.test(id ?? "")) return null;
  return join(topicDir(dataDir, slug), "data", col, `${id}.json`);
}

/** Soft-delete one note: it moves under `_deleted/<slug>-备注/`, so a mistake is recoverable. */
export function softDeleteDoc(dataDir: string, slug: string, docPath: string): boolean {
  const file = docFile(dataDir, slug, docPath);
  if (file === null || !existsSync(file)) return false;
  const dataRoot = join(topicDir(dataDir, slug), "data");
  const target = join(dataDir, "_deleted", `${slug}-备注`, relative(dataRoot, file));
  mkdirSync(dirname(target), { recursive: true });
  moveFile(file, target);
  return true;
}

function moveFile(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    // A different volume: copy then drop the source.
    writeFileSync(to, readFileSync(from));
    rmSync(from, { force: true });
  }
}

function stamp(): string {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

/** Soft-delete a whole project: it moves under `_deleted/<stamp>-<slug>/`. */
export function softDeleteTopic(dataDir: string, slug: string): string {
  const from = topicDir(dataDir, slug);
  const to = join(dataDir, "_deleted", `${stamp()}-${slug}`);
  mkdirSync(dirname(to), { recursive: true });
  moveFile(from, to);
  return to;
}

/** Every `.json` document of one collection, tolerant of a project without data. */
export function readQas(dataDir: string, slug: string): QaDoc[] {
  return listCol<QaDoc>(dataDir, slug, "qa")
    .map((doc) => doc.data)
    .filter((doc) => doc !== null && typeof doc === "object");
}

/** Project directories that look like projects (no `_` prefixed bookkeeping). */
export function projectSlugs(dataDir: string): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(dataDir);
  } catch {
    return [];
  }
  return names.filter((name) => SLUG_RE.test(name) && existsSync(topicFile(dataDir, name))).sort();
}

/** Home page data: projects, most recently used first, plus kept mind models. */
export function listTopics(dataDir: string): TopicSummary[] {
  return projectSlugs(dataDir)
    .map((slug) => {
      const topic = readJson<TopicDoc>(topicFile(dataDir, slug)) ?? { slug };
      const qas = readQas(dataDir, slug);
      qas.sort((left, right) => String(left.at ?? "").localeCompare(String(right.at ?? "")));
      // Retell pages say the model out loud; their turns are not questions, and
      // course notes (`lesson`) are content, not questions either.
      const retold = new Set(qas.filter((qa) => qa.retell && qa.thread).map((qa) => qa.thread));
      const asked = qas.filter((qa) => !retold.has(qa.thread as string) && !qa.lesson);
      const last = asked[asked.length - 1];
      return {
        slug,
        title: text(topic.title) ? (topic.title as string) : slug,
        scope: text(topic.scope) ? (topic.scope as string) : "",
        count: asked.length,
        last: last ? last.q : "",
        at: (qas[qas.length - 1]?.at as string) || (topic.createdAt as string) || "",
        preparing: topic.preparing === true,
        course: topic.course && text((topic.course as Record<string, unknown>).name) ? (topic.course as Record<string, unknown>) : null,
      };
    })
    .sort((left, right) => String(right.at).localeCompare(String(left.at)));
}

/** Mind models the learner kept, across every project, newest first. */
export function listModels(dataDir: string): ModelSummary[] {
  const out: ModelSummary[] = [];
  for (const slug of projectSlugs(dataDir)) {
    const topic = readJson<TopicDoc>(topicFile(dataDir, slug)) ?? { slug };
    for (const qa of readQas(dataDir, slug)) {
      array<Record<string, unknown>>(qa.blocks).forEach((block, index) => {
        if (block.t !== "view" || block.kind !== "draw" || !text(block.kept) || !text(block.svg)) return;
        out.push({
          slug,
          project: text(topic.title) ? (topic.title as string) : slug,
          qa: qa.id,
          thread: qa.thread || "",
          i: index,
          title: text(block.title) ? (block.title as string) : "",
          alt: text(block.alt) ? (block.alt as string) : "",
          svg: block.svg as string,
          at: block.kept as string,
        });
      });
    }
  }
  return out.sort((left, right) => String(right.at).localeCompare(String(left.at)));
}

/** Files the tutor saved under the project's `files/`, newest first. */
export function listFiles(dataDir: string, slug: string): Array<{ name: string; size: number; mtime: number }> {
  const base = join(topicDir(dataDir, slug), "files");
  const out: Array<{ name: string; size: number; mtime: number }> = [];
  const walk = (directory: string, prefix: string): void => {
    let entries: Array<import("node:fs").Dirent> = [];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || out.length >= 300) continue;
      const relativeName = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(join(directory, entry.name), relativeName);
      else if (entry.isFile()) {
        const stat = statSync(join(directory, entry.name));
        out.push({ name: relativeName, size: stat.size, mtime: stat.mtimeMs });
      }
    }
  };
  walk(base, "");
  return out.sort((left, right) => right.mtime - left.mtime);
}

/** Resolve one saved file inside the project's `files/`; reject escapes. */
export function filePath(dataDir: string, slug: string, name: string | null): string | null {
  const base = join(topicDir(dataDir, slug), "files");
  const candidate = resolve(base, String(name ?? ""));
  return name !== null && name !== "" && candidate.startsWith(base + sep) ? candidate : null;
}

/** Change fingerprints the page polls every two seconds. */
export interface RevPayload {
  page: number;
  topic: number;
  files: string;
  docs: Record<string, number>;
}

export function revOf(dataDir: string, slug: string, codeRev: number): RevPayload {
  const files = listFiles(dataDir, slug);
  const payload: RevPayload = {
    page: codeRev,
    topic: mtimeOf(topicFile(dataDir, slug)),
    files: `${files.length}:${files[0]?.mtime ?? 0}`,
    docs: {},
  };
  for (const name of collectDocNames(dataDir, slug)) {
    const id = name.slice(0, -5);
    payload.docs[`qa/${id}`] = mtimeOf(join(topicDir(dataDir, slug), "data", "qa", name));
  }
  return payload;
}

function collectDocNames(dataDir: string, slug: string): string[] {
  try {
    return readdirSync(join(topicDir(dataDir, slug), "data", "qa")).filter((name) => name.endsWith(".json"));
  } catch {
    return [];
  }
}

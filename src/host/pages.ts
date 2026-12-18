import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ROUTE_BASE } from "./http";
import { mtimeOf } from "./store";
import type { ModelSummary, TopicDoc, TopicSummary } from "./types";

/** Escape a value for an HTML text node or attribute. */
export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"]/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      default:
        return "&quot;";
    }
  });
}

/** JSON embedded inside a `<script>`: `<` escaped so content cannot close the tag. */
export function embed(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export type Theme = "dark" | "light" | "";

/** Read the panel theme out of a query string. */
export function themeOf(query: string | null | undefined): Theme {
  const value = new URLSearchParams(query ?? "").get("theme");
  return value === "dark" || value === "light" ? value : "";
}

function readAsset(assetsDir: string, name: string): string {
  return readFileSync(join(assetsDir, name), "utf8");
}

/**
 * The page code revision: editing `template.html`, `home.html` or
 * `answer-spec.md` on disk makes open pages reload without a Host restart.
 */
export function codeRev(assetsDir: string): number {
  return Math.max(
    mtimeOf(join(assetsDir, "template.html")),
    mtimeOf(join(assetsDir, "answer-spec.md")),
    mtimeOf(join(assetsDir, "home.html")),
  );
}

export interface HomeData {
  topics: TopicSummary[];
  models: ModelSummary[];
  page: number;
  course?: string;
}

/** The home page: projects, kept mind models, and the project form. */
export function homeHtml(assetsDir: string, data: HomeData): string {
  return readAsset(assetsDir, "home.html").replace("__HOME_JSON__", () => embed(data));
}

export interface TopicPageInput {
  assetsDir: string;
  topic: TopicDoc;
  spec: string;
  theme: Theme;
}

/**
 * The learning page: the upstream template with this project's `topic.json` and
 * the full answer spec injected.
 *
 * The wrapper carries `data-base` (the route prefix the page navigates back to)
 * and `data-theme` (the panel theme; empty means "follow the OS").
 */
export function topicHtml(input: TopicPageInput): string {
  const template = readAsset(input.assetsDir, "template.html");
  const attributes = [`lang="zh-CN"`, `data-base="${escapeHtml(ROUTE_BASE)}"`];
  if (input.theme !== "") attributes.push(`data-theme="${input.theme}"`);
  return (
    `<!DOCTYPE html>\n<html ${attributes.join(" ")}>\n` +
    template
      .replace("__TITLE__", () => escapeHtml(input.topic.title || "Vibe Learning"))
      .replace("__TOPIC_JSON__", () => embed(input.topic))
      .replace("__SPEC_JSON__", () => embed(input.spec)) +
    "\n</html>\n"
  );
}

/** The answer spec text every tutor call carries. */
export function readSpec(assetsDir: string): string {
  return readAsset(assetsDir, "answer-spec.md");
}

/** The topic-creation spec the background research call carries. */
export function readTopicSpec(assetsDir: string): string {
  return readAsset(assetsDir, "topic-spec.md");
}

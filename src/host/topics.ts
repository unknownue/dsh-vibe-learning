import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { LlmHost } from "./llm";
import { prepareTopic } from "./prepare";
import { newSlug, readJson, writeTopic } from "./store";
import type { ResolvedConfig, SourceRef, TopicDoc } from "./types";

/** Who the learner is, when `profile.json` says nothing. */
export const DEFAULT_LEARNER =
  "没有特别说明。当他从零学起：讲真概念、真术语，每个术语紧跟一句大白话；图上的字写成完整的话，不用暗号式的缩写。";

/** The learner description carried into every new project. */
export function learnerOf(dataDir: string): string {
  const profile = readJson<{ learner?: unknown }>(join(dataDir, "profile.json"));
  const learner = typeof profile?.learner === "string" ? profile.learner.trim() : "";
  return learner === "" ? DEFAULT_LEARNER : learner;
}

export interface CreateDeps {
  host: LlmHost;
  config: ResolvedConfig;
  dataDir: string;
  topicSpec: string;
  log: (message: string) => void;
}

export interface CreateInput {
  question: string;
  /** Facts the tutor may read: local paths or URLs. */
  sources?: SourceRef[];
  /** A ready brief: when given, background preparation is skipped. */
  brief?: string;
  learner?: string;
  /** Skip the background preparation call (the agent already knows the topic). */
  prepare?: boolean;
}

/** Trim a learner-supplied question the way the upstream home form does. */
export function normaliseQuestion(question: string): string {
  return question.replace(/\s+/g, " ").trim();
}

/**
 * Create one project: the page can start asking immediately, while preparation
 * (title, brief, sources, starters) runs in the background.
 */
export function createTopic(deps: CreateDeps, input: CreateInput): { slug: string; topic: TopicDoc } {
  const question = normaliseQuestion(input.question);
  if (question === "") throw new Error("question is required");
  if (question.length > 4000) throw new Error("question is too long (max 4000)");
  const slug = newSlug(deps.dataDir);
  const brief = (input.brief ?? "").trim();
  const topic: TopicDoc = {
    schema: 2,
    slug,
    title: question.length > 24 ? `${question.slice(0, 24)}…` : question,
    scope: "",
    learner: (input.learner ?? "").trim() !== "" ? (input.learner as string).trim() : learnerOf(deps.dataDir),
    sources: Array.isArray(input.sources) ? input.sources.slice(0, 8) : [],
    brief,
    starters: [],
    createdAt: new Date().toISOString(),
    ...(brief === "" ? { preparing: true } : {}),
  };
  writeTopic(deps.dataDir, slug, topic);
  mkdirSync(join(deps.dataDir, slug, "files"), { recursive: true });
  if (brief === "" && input.prepare !== false) {
    void prepareTopic(
      { host: deps.host, config: deps.config, dataDir: deps.dataDir, topicSpec: deps.topicSpec, log: deps.log },
      slug,
      question,
    ).catch((error: unknown) => deps.log(`topic ${slug}: preparation crashed (${String((error as Error)?.message ?? error)})`));
  }
  return { slug, topic };
}

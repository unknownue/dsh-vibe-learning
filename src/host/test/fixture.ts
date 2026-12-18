import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { QaDoc, TopicDoc } from "../types";

/** A throwaway data directory; the caller removes it. */
export function tempDataDir(prefix = "vl-test-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function remove(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function writeFile(file: string, body: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, body, "utf8");
}

export const SPEC = [
  "# 回答格式",
  "只输出 JSON 行。",
  '{"t":"text","md":"先给答案。"}',
  '{"t":"view","kind":"draw","title":"这张图在看什么","alt":"一句话","svg":"<svg viewBox=\\"0 0 720 240\\"></svg>"}',
].join("\n");

export const TOPIC_SPEC = "# 开一个学习项目\n只输出一个 JSON 对象。";

export const TINY_SVG = '<svg viewBox="0 0 720 200"><rect x="20" y="40" width="200" height="80" rx="10" style="fill:var(--accent-soft)"/><text x="120" y="86" text-anchor="middle" font-size="16">本金</text></svg>';

export function sampleTopic(slug = "demo"): TopicDoc {
  return {
    schema: 2,
    slug,
    title: "复利为什么越滚越快",
    scope: "弄懂利滚利在滚什么",
    learner: "从零学起",
    sources: [],
    brief: "复利：利息并入本金继续计息。",
    starters: ["十年能翻一倍吗？"],
    createdAt: new Date().toISOString(),
  };
}

export function sampleQa(id = "qa1", overrides: Partial<QaDoc> = {}): QaDoc {
  return {
    id,
    at: new Date().toISOString(),
    q: "复利是怎么让钱越滚越多的？",
    blocks: [
      { t: "text", md: "复利就是**利息也去生利息**。" },
      { t: "view", kind: "draw", title: "复利在滚什么", alt: "本金滚起来", svg: TINY_SVG },
      { t: "text", md: "所以时间才是最大的变量。" },
    ],
    ...overrides,
  };
}

export interface FakeHostOptions {
  selection?: { provider?: string; model?: string; reasoningEffort?: string } | null;
  /** Answer text streamed as token deltas. */
  deltas?: string[];
  /** One-shot preparation reply. */
  reply?: string;
  web?: unknown;
  failWith?: Error;
}

export interface FakeHost {
  get(name: string, strict?: boolean): unknown;
  llm: {
    prepareCall(config: Record<string, unknown>, signal?: AbortSignal): Promise<{
      config: Record<string, unknown>;
      stream(options: Record<string, unknown>): AsyncIterable<unknown>;
    }>;
  };
}

/** A Host context stand-in carrying only the seams the plugin reaches for. */
export function fakeHost(options: FakeHostOptions = {}): FakeHost {
  const deltas = options.deltas ?? ['{"t":"text","md":"先给答案。"}\n', '{"t":"view","kind":"draw","title":"图","alt":"一句话","svg":"<svg viewBox=\\"0 0 720 100\\"></svg>"}\n'];
  const llm = {
    async prepareCall(config: Record<string, unknown>) {
      if (options.failWith !== undefined) throw options.failWith;
      return {
        config,
        stream(): AsyncIterable<unknown> {
          const reply = options.reply;
          return (async function* generate() {
            if (reply !== undefined) {
              yield { type: "text-delta", text: reply };
            } else {
              for (const delta of deltas) yield { type: "text-delta", text: delta };
            }
            yield { type: "finish", reason: { kind: "stop" } };
          })();
        },
      };
    },
  };
  return {
    get(name: string): unknown {
      if (name === "agentDefaultModel") {
        const selection = options.selection === undefined ? { provider: "test", model: "test-model" } : options.selection;
        return { currentSelection: () => selection };
      }
      if (name === "web") return options.web;
      if (name === "llm") return llm;
      return undefined;
    },
    llm,
  };
}

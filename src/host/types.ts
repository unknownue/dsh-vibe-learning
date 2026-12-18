/** One fact source the tutor may read: a local path or a URL. */
export interface SourceRef {
  path?: string;
  url?: string;
  note?: string;
}

/** `topic.json`: one learning project. Unknown keys from upstream are preserved. */
export interface TopicDoc {
  schema?: number;
  slug: string;
  title?: string;
  scope?: string;
  learner?: string;
  sources?: SourceRef[];
  brief?: string;
  starters?: string[];
  createdAt?: string;
  preparing?: boolean;
  course?: Record<string, unknown>;
  [key: string]: unknown;
}

/** One block of an answer, as `answer-spec.md` defines it. */
export interface Block {
  t: "text" | "view" | "saved" | "img" | "fold";
  [key: string]: unknown;
}

/** `data/qa/<id>.json`: one question and its answer. */
export interface QaDoc {
  id: string;
  at: string;
  q: string;
  thread?: string;
  anchor?: { qa: string; start: number; end: number; text: string };
  retell?: { qa: string };
  blocks?: Block[];
  marks?: Array<{ start: number; end: number; text: string }>;
  qmarks?: Array<{ start: number; end: number; text: string }>;
  color?: string;
  interrupted?: boolean;
  kept?: string;
  lesson?: Record<string, unknown>;
  near?: string;
  [key: string]: unknown;
}

/** A row of `package.json` `dsh` config, before defaults are applied. */
export interface RawConfig {
  provider?: string;
  model?: string;
  reasoningEffort?: string;
  maxTokens?: number;
  timeoutMs?: number;
  research?: "off" | "web";
  loopbackOnly?: boolean;
  tools?: boolean;
  promptSection?: boolean;
  dataDir?: string;
  embed?: "iframe" | "window";
}

/** The resolved row config. */
export interface ResolvedConfig {
  provider: string;
  model: string;
  reasoningEffort: string;
  maxTokens: number;
  timeoutMs: number;
  research: "off" | "web";
  loopbackOnly: boolean;
  tools: boolean;
  promptSection: boolean;
  dataDir: string;
  embed: "iframe" | "window";
}

/** One rendered learning project as the home page lists it. */
export interface TopicSummary {
  slug: string;
  title: string;
  scope: string;
  count: number;
  last: string;
  at: string;
  preparing: boolean;
  course: Record<string, unknown> | null;
}

/** One kept mind model (a `draw` block with `kept`) as the home page lists it. */
export interface ModelSummary {
  slug: string;
  project: string;
  qa: string;
  thread: string;
  i: number;
  title: string;
  alt: string;
  svg: string;
  at: string;
}

/** A tool definition as `ctx.tools.register` accepts it. */
export interface ToolDefinitionLike {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  output: {
    schema: Record<string, unknown>;
    render: (args: unknown, value: unknown) => Array<{ type: "text"; text: string }>;
  };
  execute: (args: unknown, exec: unknown) => Promise<unknown>;
}

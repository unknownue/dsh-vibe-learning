import { createTopic, type CreateDeps } from "./topics";
import { lintTopic } from "./lint";
import { listTopics, readTopic } from "./store";
import type { SourceRef, ToolDefinitionLike } from "./types";

type ContentBlock = { type: "text"; text: string };

const TEXT = (text: string): ContentBlock[] => [{ type: "text", text }];

function asRecord(args: unknown): Record<string, unknown> {
  if (args === null || typeof args !== "object" || Array.isArray(args)) throw new Error("arguments must be an object");
  return args as Record<string, unknown>;
}

function optionalString(args: Record<string, unknown>, key: string, max = 4000): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`${key} must be a string`);
  const text = value.trim();
  if (text === "") return undefined;
  if (text.length > max) throw new Error(`${key} is too long (max ${max})`);
  return text;
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new Error(`${key} must be a boolean`);
  return value;
}

function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) throw new Error(`${key} must be a number`);
  return number;
}

function sourcesOf(args: Record<string, unknown>): SourceRef[] | undefined {
  const value = args.sources;
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new Error("sources must be an array");
  const out: SourceRef[] = [];
  for (const entry of value.slice(0, 8)) {
    const record = (entry ?? {}) as Record<string, unknown>;
    const path = optionalString(record, "path", 500);
    const url = optionalString(record, "url", 500);
    const note = optionalString(record, "note", 300);
    if (path === undefined && url === undefined) continue;
    out.push({ ...(path === undefined ? {} : { path }), ...(url === undefined ? {} : { url }), ...(note === undefined ? {} : { note }) });
  }
  return out;
}

/** Absolute URL of the learning page; empty when the server has not bound yet. */
function baseUrl(webServer: { getOrigin?: () => string } | undefined): string {
  try {
    return typeof webServer?.getOrigin === "function" ? webServer.getOrigin() : "";
  } catch {
    return "";
  }
}

const LIST_SCHEMA = {
  type: "object",
  properties: {
    limit: { type: "number", description: "Maximum projects to return (default 20)." },
  },
  additionalProperties: false,
};

const CREATE_SCHEMA = {
  type: "object",
  properties: {
    question: { type: "string", description: "What the learner wants to learn, in their own words." },
    sources: {
      type: "array",
      description: "Facts the tutor may read: local absolute paths or URLs, each with a short note.",
      items: {
        type: "object",
        properties: {
          path: { type: "string", description: "Absolute path to a file or folder on this machine." },
          url: { type: "string", description: "A web page the tutor may read." },
          note: { type: "string", description: "One line about what is inside." },
        },
        additionalProperties: false,
      },
    },
    brief: { type: "string", description: "A ready brief; when given, no background research runs." },
    learner: { type: "string", description: "Who the learner is, in one or two sentences." },
    prepare: { type: "boolean", description: "Run background preparation (title, brief, sources, starters). Default true." },
  },
  required: ["question"],
  additionalProperties: false,
};

const LINK_SCHEMA = {
  type: "object",
  properties: {
    slug: { type: "string", description: "Project slug; omit for the learning home page." },
  },
  additionalProperties: false,
};

export interface ToolDeps extends CreateDeps {
  webServer?: { getOrigin?: () => string };
}

/**
 * The agent-facing surface: list projects, create one (optionally with the files
 * the agent already read), and hand back the panel link. None of these call a
 * model, so they are safe to run inside a turn.
 */
export function createTools(deps: ToolDeps): ToolDefinitionLike[] {
  const url = (slug?: string): string => {
    const origin = baseUrl(deps.webServer);
    const path = slug === undefined ? "/" : `/${encodeURIComponent(slug)}/`;
    return origin === "" ? "" : `${origin}/dsh-vibe-learning${path}`;
  };

  return [
    {
      name: "vibe_learning_list",
      description: "List the Vibe Learning projects on this machine, newest first.",
      parameters: LIST_SCHEMA,
      output: {
        schema: { type: "object", properties: { projects: { type: "array" } } },
        render: (_args, value) => {
          const projects = ((value as { projects?: unknown })?.projects ?? []) as Array<Record<string, unknown>>;
          if (projects.length === 0) return TEXT("还没有学习项目。");
          return TEXT(
            projects
              .map(
                (project) =>
                  `- ${String(project.slug)} · ${String(project.title)} · ${String(project.count)} 个问题` +
                  (project.preparing === true ? " · 正在准备" : "") +
                  (typeof project.last === "string" && project.last !== "" ? ` · 最近：${project.last}` : ""),
              )
              .join("\n"),
          );
        },
      },
      execute: async (raw) => {
        const args = asRecord(raw);
        const limit = optionalNumber(args, "limit") ?? 20;
        const projects = listTopics(deps.dataDir).slice(0, Math.max(1, Math.min(100, Math.floor(limit))));
        return {
          projects: projects.map((project) => ({
            slug: project.slug,
            title: project.title,
            count: project.count,
            last: project.last,
            at: project.at,
            preparing: project.preparing,
          })),
        };
      },
    } satisfies ToolDefinitionLike,
    {
      name: "vibe_learning_create",
      description:
        "Create a Vibe Learning project and return the link to its page. Pass the files the learner is asking about as sources so the tutor can read them.",
      parameters: CREATE_SCHEMA,
      output: {
        schema: {
          type: "object",
          properties: { slug: { type: "string" }, url: { type: "string" }, title: { type: "string" } },
        },
        render: (_args, value) => {
          const record = (value ?? {}) as Record<string, unknown>;
          const link = typeof record.url === "string" && record.url !== "" ? `\n学习页：${record.url}` : "\n在侧栏点「学习」就能看到这个项目。";
          const errors = Array.isArray(record.errors) ? (record.errors as string[]) : [];
          const warn = errors.length === 0 ? "" : `\n文档还有问题，先修好再让学习者用：\n- ${errors.join("\n- ")}`;
          return TEXT(`已开好学习项目「${String(record.title)}」（${String(record.slug)}）。${link}${warn}`.trim());
        },
      },
      execute: async (raw) => {
        const args = asRecord(raw);
        const question = optionalString(args, "question", 4000);
        if (question === undefined) throw new Error("question is required");
        const created = createTopic(deps, {
          question,
          sources: sourcesOf(args),
          brief: optionalString(args, "brief", 12_000),
          learner: optionalString(args, "learner", 2000),
          prepare: optionalBoolean(args, "prepare"),
        });
        // A brief the agent wrote itself never goes through background preparation,
        // so lint the document once: a broken answer schema renders wrong later.
        const errors = lintTopic(deps.dataDir, created.slug).errors;
        return { slug: created.slug, url: url(created.slug), title: created.topic.title ?? created.slug, errors };
      },
    } satisfies ToolDefinitionLike,
    {
      name: "vibe_learning_link",
      description: "Return the address of the Learning panel, or of one project inside it.",
      parameters: LINK_SCHEMA,
      output: {
        schema: { type: "object", properties: { url: { type: "string" }, exists: { type: "boolean" } } },
        render: (_args, value) => {
          const record = (value ?? {}) as Record<string, unknown>;
          if (record.exists === false) return TEXT("没有这个学习项目。");
          return TEXT(`学习页：${String(record.url)}\n（在侧栏点「学习」也能打开。）`);
        },
      },
      execute: async (raw) => {
        const args = asRecord(raw);
        const slug = optionalString(args, "slug", 120);
        if (slug !== undefined && readTopic(deps.dataDir, slug) === null) {
          return { url: url(), exists: false };
        }
        return { url: url(slug), exists: true };
      },
    } satisfies ToolDefinitionLike,
  ];
}

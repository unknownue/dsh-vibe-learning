import { mkdirSync } from "node:fs";

import { assetsDir, createLogger, resolveConfig } from "./config";
import { ROUTE_BASE } from "./http";
import { createModelCatalog } from "./models";
import { readSpec, readTopicSpec } from "./pages";
import { createHandler } from "./routes";
import { createStorageSettings } from "./storage-settings";
import { createTools } from "./tools";
import type { RawConfig, ToolDefinitionLike } from "./types";

export const name = "dsh-vibe-learning";
export const inject = ["webServer"];

const PROMPT_SECTION = "vibe-learning:panel";
const PROMPT_ORDER = 160;

const PANEL_NOTE = [
  "A Vibe Learning panel exists in this GUI's sidebar (学习): the learner asks one sentence and the tutor answers while drawing the model as an SVG diagram,",
  "with notes, marks, retells and kept mind models, all stored under $DSH_HOME/vibe-learning.",
  "Use vibe_learning_list to see the projects, vibe_learning_create to open one (pass the files the learner is asking about as sources), and vibe_learning_link to hand back a link.",
  "Do not answer as the tutor yourself in this conversation; the panel runs its own tutor call with answer-spec.md.",
].join(" ");

/**
 * Host half: the upstream learning pages served under `/dsh-vibe-learning`, the
 * project and Q&A store, the streaming tutor call over `ctx.llm`, background topic
 * preparation, and the `vibe_learning_*` agent tools.
 */
export function apply(ctx: any, raw: RawConfig = {}): void {
  const config = resolveConfig(raw);
  const assets = assetsDir();
  mkdirSync(config.dataDir, { recursive: true });
  const log = createLogger(config.dataDir);

  const handler = createHandler({
    host: ctx,
    config,
    dataDir: config.dataDir,
    assetsDir: assets,
    log,
    settings: createStorageSettings(ctx, raw, config),
    models: createModelCatalog(ctx, config),
  });

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "prefix",
        path: ROUTE_BASE,
        handler,
      }),
    "vibe-learning: http routes",
  );

  if (config.tools) {
    ctx.inject(["tools"], (scope: any) => {
      scope.effect(() => {
        const definitions: ToolDefinitionLike[] = createTools({
          host: scope,
          config,
          dataDir: config.dataDir,
          topicSpec: readTopicSpec(assets),
          log,
          webServer: ctx.webServer,
        });
        const disposers = definitions.map((definition) => scope.tools.register(definition));
        log(`registered ${disposers.length} agent tools`);
        return () => {
          for (const dispose of disposers) dispose();
        };
      }, "vibe-learning: agent tools");
    });
  }

  if (config.promptSection) {
    ctx.inject(["systemPrompt"], (scope: any) => {
      scope.effect(
        () =>
          scope.systemPrompt.section({
            name: PROMPT_SECTION,
            order: PROMPT_ORDER,
            text: () => PANEL_NOTE,
          }),
        "vibe-learning: system prompt section",
      );
    });
  }

  log(
    `ready: data=${config.dataDir} research=${config.research} embed=${config.embed} ` +
      `provider=${config.provider || "(agent default)"} model=${config.model || "(agent default)"} ` +
      `effort=${config.reasoningEffort || "(model default)"} maxTokens=${config.maxTokens} ` +
      `spec=${readSpec(assets).length}B assets=${assets}`,
  );
}

export { createHandler } from "./routes";
export { createTools } from "./tools";

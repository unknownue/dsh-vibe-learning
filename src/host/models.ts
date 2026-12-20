import { resolveRoute, type ModelRoute } from "./llm";
import type { ResolvedConfig } from "./types";

/**
 * What the learning page's model selector needs:
 *   - `catalog`: DSH's own model directory (`modelController.catalog()`): provider groups,
 *     each model with its reasoning-effort list and default effort, plus the deployment default.
 *   - `baseline`: the route this plugin would use without an explicit page selection
 *     (row config provider/model, otherwise the agent default selection).
 */
export interface ModelCatalogView {
  catalog: unknown;
  baseline: { provider: string; model: string; reasoningEffort?: string } | null;
}

export interface ModelCatalogApi {
  read(): Promise<ModelCatalogView>;
}

export function createModelCatalog(ctx: any, config: ResolvedConfig): ModelCatalogApi {
  return {
    async read(): Promise<ModelCatalogView> {
      const controller = typeof ctx?.get === "function" ? ctx.get("modelController", false) : undefined;
      if (controller === undefined || controller === null || typeof controller.catalog !== "function") {
        throw new Error("model catalog unavailable");
      }
      const catalog = await controller.catalog();
      let baseline: ModelRoute | null = null;
      try {
        const route = resolveRoute(ctx, config);
        baseline = { provider: route.provider, model: route.model, ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }) };
      } catch {
        baseline = null;
      }
      return { catalog, baseline };
    },
  };
}

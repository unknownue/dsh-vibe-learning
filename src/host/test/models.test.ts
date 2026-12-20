import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveConfig } from "../config";
import { createModelCatalog } from "../models";

const catalog = {
  default: { provider: "p1", model: "m1" },
  routableProviders: ["p1"],
  groups: [{ id: "p1", name: "Provider One", models: [{ id: "m1", name: "Model One", reasoning: { efforts: [{ id: "high", name: "High" }], defaultEffort: "high" } }] }],
  failures: [],
};
const selection = { provider: "p1", model: "m1" };

test("the model catalog reuses DSH's modelController catalog and reports the plugin baseline", async () => {
  const ctx = {
    get(name: string) {
      if (name === "modelController") return { catalog: async () => catalog };
      if (name === "agentDefaultModel") return { currentSelection: () => selection };
      return undefined;
    },
  };
  const view = await createModelCatalog(ctx, resolveConfig({ research: "off" })).read();
  assert.deepEqual(view.catalog, catalog);
  assert.deepEqual(view.baseline, { provider: "p1", model: "m1" });
});

test("an explicit plugin row route is the baseline, effort included", async () => {
  const ctx = { get(name: string) { return name === "modelController" ? { catalog: async () => catalog } : undefined; } };
  const config = resolveConfig({ research: "off", provider: "p9", model: "m9", reasoningEffort: "low" });
  const view = await createModelCatalog(ctx, config).read();
  assert.deepEqual(view.baseline, { provider: "p9", model: "m9", reasoningEffort: "low" });
});

test("without a modelController the catalog read fails loudly; without any default the baseline is null", async () => {
  await assert.rejects(() => createModelCatalog({ get: () => undefined }, resolveConfig({ research: "off" })).read(), /model catalog unavailable/);
  const ctx = { get(name: string) { return name === "modelController" ? { catalog: async () => catalog } : undefined; } };
  const view = await createModelCatalog(ctx, resolveConfig({ research: "off" })).read();
  assert.equal(view.baseline, null);
});

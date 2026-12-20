import { existsSync } from "node:fs";
import { resolve as resolvePath } from "node:path";

import { build } from "esbuild";

// Build one face (or both):
//   node esbuild.config.mjs            -> client + host
//   node esbuild.config.mjs client     -> client only
//   node esbuild.config.mjs host       -> host only + the modules scripts import
//
// Client: DSH client modules are `window.__ModuleLoader__.load({ id, factory })`
// factories; React and react/jsx-runtime come from the host module loader.
// Host: one ESM entry per row/test; node builtins stay external.

const target = process.argv[2] ?? "all";
const want = (face) => target === "all" || target === face;

// esbuild resolves neither extensionless relative imports nor `.js` -> `.ts`;
// this plugin restores the TypeScript-style resolution the sources rely on.
const resolveTsExtensions = {
  name: "resolve-ts-extensions",
  setup(build) {
    build.onResolve({ filter: /^\.\.?(?:\/|$)/ }, (args) => {
      const base = resolvePath(args.resolveDir, args.path);
      for (const extension of [".ts", ".tsx", ".json", ".js"]) {
        if (existsSync(base + extension)) return { path: base + extension };
      }
      return undefined;
    });
  },
};

if (want("client")) {
  const preamble = `window.__ModuleLoader__.load({
  id: "dsh-vibe-learning",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
`;

  const epilogue = `
    return module.exports;
  }
});
`;

  await build({
    entryPoints: ["src/client/index.tsx"],
    bundle: true,
    format: "cjs",
    outfile: "lib/client.js",
    target: "es2022",
    jsx: "automatic",
    jsxImportSource: "react",
    plugins: [resolveTsExtensions],
    loader: {
      ".css": "text",
      ".json": "json",
    },
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    banner: { js: preamble },
    footer: { js: epilogue },
    // React and React DOM are host-provided static modules: the panel must
    // require them, never inline a second React DOM.
    external: ["react", "react/jsx-runtime", "react-dom", "react-dom/client"],
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: true,
    keepNames: true,
    sourcemap: false,
  });

  console.log("built lib/client.js");
}

if (want("host")) {
  await build({
    entryPoints: [
      "src/host/index.ts",
      // Standalone modules the verify scripts import without a running Host.
      "src/host/pages.ts",
      "src/host/store.ts",
      "src/host/lint.ts",
      "src/host/test/store.test.ts",
      "src/host/test/pages.test.ts",
      "src/host/test/prepare.test.ts",
      "src/host/test/routes.test.ts",
      "src/host/test/tools.test.ts",
      "src/host/test/storage-settings.test.ts",
      "src/host/test/models.test.ts",
    ],
    outbase: "src/host",
    outdir: "lib",
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    packages: "external",
    plugins: [resolveTsExtensions],
    minify: false,
    sourcemap: false,
  });

  console.log("built host entries (index + pages/store/lint + test/*)");
}

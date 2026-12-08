import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "bun:test";
import { createRegistry } from "@micro-chef/core";
import { composeConfig } from "../src/backend";

const root = join(tmpdir(), "chef backend root");
const ctx = (extra: object = {}): import("../src/config").BuildContext => ({
  root,
  command: "build",
  mode: "production",
  app: { scope: "test", name: "x" },
  config: {
    basePath: "",
    app: { scope: "test", name: "x", entry: join(root, "src/index.ts") },
    server: { port: 3000, host: "localhost" },
    dev: { port: 3000, host: "localhost" },
    output: { dir: join(root, "dist"), assetPrefix: "auto" },
    rsbuild: {},
  },
  signal: new AbortController().signal,
  logger: console,

  onDispose() {},

  extensions: createRegistry(),
  overrides: {},
  ...extra,
});

test("backend selects addresses by command and uses the dev address for HMR CSP", async () => {
  for (const command of ["dev", "build"]) {
    for (const mode of ["development", "production", "staging"]) {
      const context = ctx({
        command,
        mode,
        config: {
          ...ctx().config,
          dev: { host: "127.0.0.1", port: 3100 },
          server: { host: "0.0.0.0", port: 8080 },
          security: { csp: true },
        },
      });
      const config = await composeConfig(context);
      expect(config.server).toMatchObject(
        command === "dev"
          ? { host: "127.0.0.1", port: 3100 }
          : { host: "0.0.0.0", port: 8080 },
      );
      if (command === "dev") {
        expect(config.server?.headers?.["Content-Security-Policy"]).toContain(
          "ws://127.0.0.1:3100/rsbuild-hmr",
        );
      }
    }
  }
});

test("backend maps strict port, production mode and public env only", async () => {
  const c = await composeConfig(ctx());

  expect(c.server?.strictPort).toBe(true);
  expect(c.server?.base).toBe("/");
  expect(c.server?.cors).toEqual({ origin: [] });
  expect(c.mode).toBe("production");
});
test("configure cannot override explicit port or root", async () => {
  const c = ctx();

  c.overrides = { port: 3000 };
  c.config.rsbuild.configure = (config) => {
    config.server = { ...config.server, port: 4000 };
  };
  await expect(composeConfig(c)).rejects.toThrow(/port/);
});

test("configuration callbacks cannot access mutable registry internals", async () => {
  const c = ctx();

  c.config.rsbuild.configure = (_config, context) => {
    expect("registry" in context).toBe(false);
    expect("extensions" in context).toBe(false);
    expect("overrides" in context).toBe(false);
  };
  await composeConfig(c);
});

test("backend includes React support without project configuration", async () => {
  const config = await composeConfig(ctx());
  const plugins = await Promise.all(config.plugins ?? []);

  expect(
    plugins.some(
      (plugin) =>
        plugin && !Array.isArray(plugin) && plugin.name === "rsbuild:react",
    ),
  ).toBe(true);
});

test("configure cannot change the Chef output root without CLI overrides", async () => {
  for (const distPath of ["custom-output", { root: "custom-output" }]) {
    const context = ctx();

    context.config.rsbuild.configure = (config) => {
      config.output = { ...config.output, distPath };
    };

    await expect(composeConfig(context)).rejects.toThrow(
      /output\.dir.*--out-dir/,
    );
  }
});

test("configure preserves equivalent output paths and asset subdirectories", async () => {
  const context = ctx({ overrides: { "out-dir": join(root, "dist") } });

  context.config.rsbuild.configure = (config) => {
    config.output = {
      ...config.output,
      distPath: { root: "./dist/", js: "scripts" },
    };
  };

  const config = await composeConfig(context);

  expect(config.output?.distPath).toEqual({ root: "./dist/", js: "scripts" });
});

test("CSP headers survive custom configuration and use report-only when requested", async () => {
  const context = ctx({
    config: {
      ...ctx().config,
      security: { csp: { reportOnly: true, directives: { imgSrc: [] } } },
    },
  });
  const config = await composeConfig(context);
  expect(
    config.server?.headers?.["Content-Security-Policy-Report-Only"],
  ).toContain("img-src 'none';");
  expect(config.server?.headers?.["Content-Security-Policy"]).toBeUndefined();
});

test("CSP refuses manual headers regardless of casing", async () => {
  for (const header of [
    "content-security-policy",
    "CONTENT-SECURITY-POLICY-REPORT-ONLY",
  ]) {
    const context = ctx({
      config: { ...ctx().config, security: { csp: true } },
    });
    context.config.rsbuild.configure = (config) => {
      config.server = {
        ...config.server,
        headers: { [header]: "default-src *" },
      };
    };
    await expect(composeConfig(context)).rejects.toThrow(/CSP/);
  }
});

test("dev CSP targets the configured HMR endpoint without eval", async () => {
  const context = ctx({
    command: "dev",
    mode: "development",
    config: { ...ctx().config, security: { csp: true } },
  });
  context.config.rsbuild.configure = (config) => {
    config.dev = {
      ...config.dev,
      client: {
        host: "hmr.example.com",
        port: 4443,
        protocol: "wss",
        path: "/updates",
      },
    };
  };
  const config = await composeConfig(context);
  const header = config.server?.headers?.["Content-Security-Policy"];
  expect(header).toContain(
    "connect-src 'self' wss://hmr.example.com:4443/updates;",
  );
  expect(header).not.toContain("unsafe-eval");
});

test("dev CSP safely serializes HMR paths containing policy delimiters", async () => {
  const context = ctx({
    command: "dev",
    config: { ...ctx().config, security: { csp: true } },
  });
  context.config.rsbuild.configure = (config) => {
    config.dev = { client: { path: "/updates;v1,stream" } };
  };
  const config = await composeConfig(context);
  expect(config.server?.headers?.["Content-Security-Policy"]).toContain(
    "ws://localhost:3000/updates%3Bv1%2Cstream;",
  );
});

test("dev CSP supports Rsbuild port placeholders and skips unused HMR resolution", async () => {
  for (const explicit of [false, true]) {
    const context = ctx({
      command: "dev",
      config: {
        ...ctx().config,
        security: {
          csp: explicit ? { directives: { connectSrc: ["'self'"] } } : true,
        },
      },
    });
    context.config.rsbuild.configure = (config) => {
      config.dev = {
        client: {
          host: explicit ? "unused host" : "localhost",
          port: "<port>",
        },
      };
    };
    const config = await composeConfig(context);
    expect(config.server?.headers?.["Content-Security-Policy"]).toContain(
      explicit
        ? "connect-src 'self';"
        : "connect-src 'self' ws://localhost:3000/rsbuild-hmr;",
    );
  }
});

for (const [command, mode, flag, enabled] of [
  ["dev", "development", "1", true],
  ["dev", "staging", "1", true],
  ["dev", "development", undefined, false],
  ["dev", "development", "", false],
  ["dev", "development", "0", false],
  ["dev", "development", "false", false],
  ["dev", "production", "1", false],
  ["build", "production", "1", false],
  ["build", "development", "1", false],
  ["preview", "development", "1", false],
] as const) {
  test(`React Scan: ${command}, ${mode}, flag=${flag}`, async () => {
    const previous = process.env.CHEF_REACT_SCAN;

    if (flag === undefined) {
      delete process.env.CHEF_REACT_SCAN;
    } else {
      process.env.CHEF_REACT_SCAN = flag;
    }

    try {
      const config = await composeConfig(ctx({ command, mode }));
      const tags = config.html?.tags;
      const serialized = JSON.stringify({ tags, copy: config.output?.copy });

      expect(serialized.includes("react-scan")).toBe(enabled);
      expect(config.source?.define).not.toHaveProperty(
        "process.env.CHEF_REACT_SCAN",
      );
    } finally {
      if (previous === undefined) {
        delete process.env.CHEF_REACT_SCAN;
      } else {
        process.env.CHEF_REACT_SCAN = previous;
      }
    }
  });
}

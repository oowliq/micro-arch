import { test, expect } from "bun:test";
import { resolveChefConfig, validateConfig } from "../src/config";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(tmpdir(), "chef config root");
const ctx = { root, command: "build", mode: "production" };

test("dev and production addresses have independent defaults and command overrides", () => {
  const app = { scope: "test", name: "addresses" };
  const server = { host: "0.0.0.0", port: 8080, options: { label: "shared" } };

  for (const command of ["dev", "build", "preview"]) {
    for (const mode of ["development", "production", "staging"]) {
      const context = { ...ctx, command, mode };
      const defaults = resolveChefConfig({ app, server }, {}, context);
      expect(defaults.dev).toEqual({ host: "localhost", port: 3000 });
      expect(defaults.server).toEqual(server);
      expect(Object.isFrozen(defaults.dev)).toBe(true);

      const config = resolveChefConfig(
        { app, server, dev: { port: 3100 } },
        { host: "127.0.0.1", port: 3200 },
        context,
      );
      expect(config.dev).toEqual(
        command === "dev"
          ? { host: "127.0.0.1", port: 3200 }
          : { host: "localhost", port: 3100 },
      );
      expect(config.server).toEqual(
        command === "dev"
          ? server
          : { ...server, host: "127.0.0.1", port: 3200 },
      );
    }
  }

  const config = resolveChefConfig(
    { app, dev: { host: "127.0.0.1" } },
    {},
    ctx,
  );
  expect(config.dev).toEqual({ host: "127.0.0.1", port: 3000 });
  expect(config.server).toEqual({ host: "localhost", port: 3000 });
});

test("dev rejects invalid addresses and unrelated server options", () => {
  for (const dev of [
    { port: 0 },
    { port: 65536 },
    { port: 1.5 },
    { port: Infinity },
    { host: "" },
    { host: "   " },
    { port: "private-sentinel" },
    { options: {} },
    { modules: [] },
    { typo: true },
  ]) {
    const validate = () =>
      validateConfig({ app: { scope: "test", name: "addresses" }, dev });

    expect(validate).toThrow("dev");
    expect(validate).not.toThrow("private-sentinel");
  }
});

test("application mounts cannot occupy the reserved proxy namespace", () => {
  for (const basePath of [
    "/__chef/remotes/archive",
    "/team/__chef/apps/layout/assets",
  ]) {
    expect(() =>
      validateConfig({ app: { scope: "test", name: "paths" }, basePath }),
    ).toThrow("basePath");
  }
  for (const entry of [
    "/__chef/remotes/archive/mf-manifest.json",
    "https://apps.test/team/%5f%5fchef/apps/layout/assets/mf-manifest.json",
  ]) {
    expect(() =>
      validateConfig({
        app: { scope: "test", name: "paths" },
        federation: { remotes: [{ name: "@test/layout", entry }] },
      }),
    ).toThrow("federation.remotes");
  }
});

test("server public URL and remote API proxy are explicit validated configuration", () => {
  const app = { scope: "test", name: "paths" };
  for (const publicUrl of [
    "/",
    "/demo/app",
    "https://api.example.test/demo/",
  ]) {
    expect(
      resolveChefConfig({ app, server: { publicUrl } }, {}, ctx).server
        .publicUrl,
    ).toBe(publicUrl);
  }
  const remote = {
    name: "@test/layout",
    entry: "/test-layout/mf-manifest.json",
    serverProxy: { credentials: true },
  };
  expect(
    resolveChefConfig({ app, federation: { remotes: [remote] } }, {}, ctx)
      .federation,
  ).toMatchObject({ remotes: [remote] });
  for (const publicUrl of [
    "//private-sentinel",
    "https://user:private-sentinel@api.test/",
    "/app/../private-sentinel",
    "https://api.test/app?private-sentinel",
    "https://api.test/%2e%2e/private-sentinel",
  ]) {
    expect(() => validateConfig({ app, server: { publicUrl } })).toThrow(
      "server.publicUrl",
    );
  }
});

test("typesOrigin accepts only HTTP origins without leaking invalid values", () => {
  const app = { scope: "test", name: "types" };
  const config = resolveChefConfig(
    { app, federation: { typesOrigin: "https://example.com/" } },
    {},
    ctx,
  );

  expect(config.federation).toMatchObject({
    typesOrigin: "https://example.com",
  });

  for (const typesOrigin of [
    "/",
    "ftp://example.com",
    "https://example.com/path",
    "https://example.com?token=private-sentinel",
    "https://user:private-sentinel@example.com",
  ]) {
    try {
      validateConfig({ app, federation: { typesOrigin } });
      throw new Error("Expected invalid origin");
    } catch (error) {
      expect(String(error)).toContain("federation.typesOrigin");
      expect(String(error)).not.toContain("private-sentinel");
    }
  }
});

test("config applies defaults and explicit overrides without undefined erasure", () => {
  const c = resolveChefConfig(
    { app: { scope: "test", name: "catalog" }, server: { port: 4000 } },
    { port: 5000, host: undefined },
    ctx,
  );

  expect(c.server).toEqual({ port: 5000, host: "localhost" });
  expect(c.app.entry).toBe(join(root, "src/index.ts"));
  expect(c.output.dir).toBe(join(root, "dist"));
  expect(c.federation).toEqual({
    exposes: {},
    remotes: [],
    shared: {},
    runtimePlugins: [],
  });
  expect(Object.isFrozen(c.server)).toBe(true);
});
test("config rejects unknown keys, invalid types, names, ports and paths", () => {
  for (const c of [
    { app: { scope: "test", name: "x" }, typo: true },
    { app: { scope: "test", name: "bad name" } },
    { app: { scope: "test", name: "x" }, server: { port: 0 } },
    { app: { scope: "test", name: "x" }, server: { port: Infinity } },
    { app: { scope: "test", name: "x" }, output: { dir: "" } },
    { app: { scope: "test", name: "x" }, federation: { remotes: { x: 4 } } },
  ]) {
    expect(() => validateConfig(c)).toThrow();
  }

  expect(() =>
    validateConfig({
      app: { scope: "test", name: "x" },
      server: { port: "3000" },
    }),
  ).toThrow(/server.port/);
});
test("federation false and custom output remain explicit", () => {
  const c = resolveChefConfig(
    {
      app: { scope: "test", name: "x", entry: "./client/main.ts" },
      federation: false,
    },
    { "out-dir": "build" },
    ctx,
  );

  expect(c.federation).toBe(false);
  expect(c.output.dir).toBe(join(root, "build"));
  expect(c.app.entry).toBe(join(root, "client/main.ts"));
});

test("configuration validation reports all invalid fields without exposing input values", () => {
  expect(() =>
    validateConfig({
      app: { scope: "test", name: "invalid name" },
      server: { port: "private-sentinel", host: "" },
    }),
  ).toThrow(/app.name[\s\S]*server.port[\s\S]*server.host/);

  try {
    validateConfig({
      app: { scope: "test", name: "catalog" },
      server: { port: "private-sentinel" },
    });
  } catch (error) {
    expect(String(error)).not.toContain("private-sentinel");
  }
});

test("shared dependency settings validate nested flags and reject typos", () => {
  expect(() =>
    validateConfig({
      app: { scope: "test", name: "catalog" },
      federation: { shared: { react: { singleton: "yes" } } },
    }),
  ).toThrow(/federation.shared/);
  expect(() =>
    validateConfig({
      app: { scope: "test", name: "catalog" },
      federation: { shared: { react: { singelton: true } } },
    }),
  ).toThrow();
});

test("scoped identity is required even with federation disabled", () => {
  expect(() =>
    validateConfig({ app: { name: "mfe" }, federation: false }),
  ).toThrow(/app.scope/);

  for (const scope of ["", "@admin", "../admin", "Admin", "admin/team"]) {
    expect(() => validateConfig({ app: { scope, name: "mfe" } })).toThrow(
      /app.scope/,
    );
  }
});

test("scoped remotes accept names and explicit entries with a scoped asset base", () => {
  const configuration = resolveChefConfig(
    {
      app: { scope: "admin", name: "mfe" },
      federation: {
        remotes: [
          "@admin/widgets",
          { name: "@admin/reports", entry: "/custom/reports/mf-manifest.json" },
          {
            name: "@other/mfe",
            entry: "http://localhost:3001/other/mfe/mf-manifest.json",
          },
        ],
      },
    },
    {},
    ctx,
  );

  expect(configuration.app.scope).toBe("admin");
  expect(configuration.app.name).toBe("mfe");
  expect(configuration.output.assetPrefix).toBe("auto");
  expect(configuration.federation).toMatchObject({
    remotes: [
      "@admin/widgets",
      { name: "@admin/reports", entry: "/custom/reports/mf-manifest.json" },
      {
        name: "@other/mfe",
        entry: "http://localhost:3001/other/mfe/mf-manifest.json",
      },
    ],
  });
  expect(
    resolveChefConfig(
      { app: { scope: "admin", name: "mfe" }, output: { assetPrefix: "auto" } },
      {},
      ctx,
    ).output.assetPrefix,
  ).toBe("auto");
});

test("remote validation rejects ambiguous identities and unsafe or page-relative entries", () => {
  for (const remotes of [
    ["widgets"],
    ["@admin/../widgets"],
    [{ attributes: { name: "widgets" } }],
    [{ name: "@admin/widgets", entry: null }],
    ["@admin/widgets", { name: "@admin/widgets" }],
    ["@admin/widgets", { name: "@admin/widgets", entry: "/other.json" }],
    ...[
      "",
      "relative.json",
      "//other.test/mf.json",
      "javascript:alert(1)",
      "https://user:secret@example.com/mf.json",
      "/bad\\path",
      "/../mf.json",
    ].map((entry) => [{ name: "@admin/widgets", entry }]),
  ]) {
    expect(() =>
      validateConfig({
        app: { scope: "admin", name: "mfe" },
        federation: { remotes },
      }),
    ).toThrow(/federation.remotes/);
  }
});

test("manifest entries require the JSON suffix recognized by federation runtime", () => {
  for (const entry of [
    "/api/manifest",
    "https://example.com/manifest.JSON",
    "/api/manifest?format=.json",
  ]) {
    expect(() =>
      validateConfig({
        app: { scope: "admin", name: "mfe" },
        federation: { remotes: [{ name: "@admin/widgets", entry }] },
      }),
    ).toThrow(/federation.remotes/);
  }

  expect(() =>
    validateConfig({
      app: { scope: "admin", name: "mfe" },
      federation: {
        remotes: [
          { name: "@admin/widgets", entry: "/custom/manifest.json?v=2" },
        ],
      },
    }),
  ).not.toThrow();
});

test("basePath defaults to root and normalizes trailing slashes", () => {
  expect(
    resolveChefConfig({ app: { scope: "test", name: "x" } }, {}, ctx).basePath,
  ).toBe("");

  for (const [input, expected] of [
    ["", ""],
    ["/", ""],
    ["/demo/shell", "/demo/shell"],
    ["/demo/shell/", "/demo/shell"],
  ]) {
    expect(
      resolveChefConfig(
        { app: { scope: "test", name: "x" }, basePath: input },
        {},
        ctx,
      ).basePath,
    ).toBe(expected);
  }

  for (const basePath of [
    "relative",
    "//host",
    "/a//b",
    "/../a",
    "/a/../b",
    "/a?b",
    "/a#b",
    "/a%2fb",
    "/a b",
    "/a\\b",
  ]) {
    expect(() =>
      validateConfig({ app: { scope: "test", name: "x" }, basePath }),
    ).toThrow(/basePath/);
  }
});

test("backends config normalizes prefixes, preserves targets and freezes mappings", () => {
  const app = { scope: "test", name: "proxy" };

  expect(resolveChefConfig({ app }, {}, ctx).backends).toEqual([]);
  const config = resolveChefConfig(
    { app, backends: [{ from: "/api/", to: "http://localhost:8080/v1/" }] },
    {},
    ctx,
  );

  expect(config.backends).toEqual([
    { from: "/api", to: "http://localhost:8080/v1/" },
  ]);
  expect(Object.isFrozen(config.backends[0])).toBe(true);

  for (const backends of [
    [{ from: "relative", to: "http://localhost" }],
    [{ from: "/api", to: "http://localhost", typo: true }],
    [
      { from: "/api", to: "http://localhost" },
      { from: "/api/", to: "http://localhost" },
    ],
  ]) {
    expect(() => validateConfig({ app, backends })).toThrow(/backends/);
  }
});

test("backend errors retain individual schema paths without exposing target values", () => {
  const validate = () =>
    validateConfig({
      app: { scope: "test", name: "proxy" },
      backends: [
        { from: "relative", to: { value: "private-sentinel@example.com" } },
      ],
    });

  expect(validate).toThrow(/\n {2}backends\.0\.from:/);
  expect(validate).toThrow(/\n {2}backends\.0\.to:/);
  expect(() =>
    validateConfig({
      app: { scope: "test", name: "proxy" },
      backends: [
        { from: "/api", to: "http://example.com" },
        { from: "/api/", to: "http://example.com" },
      ],
    }),
  ).toThrow(/\n {2}backends\.1\.from:/);

  try {
    validate();
  } catch (error) {
    expect(String(error)).not.toContain("private-sentinel");
    expect(String(error)).not.toContain("example.com");
  }
});

test("devOrigin normalizes origins and rejects secrets and paths", () => {
  const app = { scope: "test", name: "proxy" };
  const config = resolveChefConfig(
    { app, federation: { devOrigin: "https://example.com/" } },
    {},
    ctx,
  );
  expect(config.federation).toMatchObject({ devOrigin: "https://example.com" });

  for (const devOrigin of [
    "/",
    "ftp://example.com",
    "https://example.com/path",
    "https://example.com?token=private-sentinel",
    "https://user:private-sentinel@example.com",
  ]) {
    try {
      validateConfig({ app, federation: { devOrigin } });
      throw new Error("Expected invalid origin");
    } catch (error) {
      expect(String(error)).toContain("federation.devOrigin");
      expect(String(error)).not.toContain("private-sentinel");
    }
  }
});

test("runtime config keeps only explicit env bindings and rejects malformed maps", () => {
  const app = { scope: "test", name: "runtime" };
  const resolved = resolveChefConfig(
    { app, runtimeConfig: { apiUrl: "APP_API_URL" } },
    {},
    ctx,
  );
  expect(resolved.runtimeConfig).toEqual({ apiUrl: "APP_API_URL" });
  expect(Object.isFrozen(resolved.runtimeConfig)).toBe(true);
  expect(resolveChefConfig({ app }, {}, ctx).runtimeConfig).toBeUndefined();
  for (const runtimeConfig of [
    [],
    { apiUrl: 42 },
    { apiUrl: "" },
    { apiUrl: "bad name" },
    JSON.parse('{"__proto__":"VALUE"}'),
  ]) {
    expect(() => validateConfig({ app, runtimeConfig })).toThrow(
      "runtimeConfig",
    );
  }
});

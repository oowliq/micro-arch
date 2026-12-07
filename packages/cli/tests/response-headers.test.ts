import { expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareChefConfig } from "../src/configuration/transform";
import { resolveChefConfig } from "../src/configuration/resolve";
import { validateConfig } from "../src/configuration/validation";
import type { ServerHeaders } from "@micro-chef/server";

const app = { scope: "test", name: "headers" };
const context = {
  root: join(tmpdir(), "chef headers config"),
  configFile: "/chef.config.ts",
  command: "build",
  mode: "production",
  target: "standalone" as const,
  signal: new AbortController().signal,
  logger: { info() {}, warn() {}, error() {} },
};

test("null header operations survive resolution and backend inheritance settings", async () => {
  const config = await prepareChefConfig(
    {
      app,
      server: {
        headers: {
          ETag: { value: null, inherit: false },
          "X-Removed": { value: null, inherit: true },
        },
      },
      backends: [
        {
          from: "/api",
          to: "http://localhost",
          headers: { "X-Removed": "restored", "X-Upstream": null },
        },
      ],
    },
    context,
  );
  const resolved = resolveChefConfig(config, {}, context);
  expect(resolved.server.headers?.ETag.value).toBeNull();
  expect(resolved.backends[0]?.headers?.["X-Upstream"]).toBeNull();
});

test("managed transport and validator conflicts fail explicitly", () => {
  for (const [name, value] of [
    ["Content-Length", null],
    ["Content-Encoding", "gzip"],
    ["Vary", null],
    ["X-Request-ID", "fixed"],
    ["ETag", '"fixed"'],
  ]) {
    expect(() =>
      validateConfig({
        app,
        server: { headers: { [String(name)]: { value, inherit: true } } },
      }),
    ).toThrow("server.headers");
  }
});

test("headers survive preset composition and resolution with explicit per-header inheritance", async () => {
  const config = await prepareChefConfig(
    {
      app,
      preset: {
        server: {
          headers: {
            "Timing-Allow-Origin": { value: "*", inherit: true },
            "X-Frontend": { value: "frontend", inherit: false },
          },
        },
      },
      backends: [
        {
          from: "/api",
          to: "http://localhost",
          headers: {
            "timing-allow-origin": "https://example.com",
            "X-Backend": "api",
          },
        },
      ],
    },
    context,
  );
  const resolved = resolveChefConfig(config, {}, context);
  expect(resolved.server.headers).toEqual({
    "Timing-Allow-Origin": { value: "*", inherit: true },
    "X-Frontend": { value: "frontend", inherit: false },
  });
  expect(resolved.backends[0]?.headers).toEqual({
    "timing-allow-origin": "https://example.com",
    "X-Backend": "api",
  });
  expect(
    Object.isFrozen(resolved.server.headers?.["Timing-Allow-Origin"]),
  ).toBe(true);
  expect(Object.isFrozen(resolved.backends[0]?.headers)).toBe(true);
});

test("a project's header dictionary replaces the preset dictionary and an empty dictionary clears it", async () => {
  const replacements: ServerHeaders[] = [
    {},
    { "X-New": { value: "new", inherit: false } },
  ];
  for (const headers of replacements) {
    const config = await prepareChefConfig(
      {
        app,
        preset: {
          server: { headers: { "X-Old": { value: "old", inherit: true } } },
        },
        server: { headers },
      },
      context,
    );
    expect(resolveChefConfig(config, {}, context).server.headers).toEqual(
      headers,
    );
  }
});

for (const headers of [
  { "Bad Name": { value: "private-sentinel", inherit: true } },
  { "X-Test\n": { value: "private-sentinel", inherit: true } },
  { "X-Test": { value: "private-sentinel\n", inherit: true } },
  { "X-Test": { value: "private-sentinel\r", inherit: true } },
  { "X-Test": { value: "private-sentinel\r\nInjected: yes", inherit: true } },
  { "X-Test": { value: "private-sentinel\0", inherit: true } },
  { "X-Test": { value: "private-sentinel", inherit: "yes" } },
  { "X-Test": { value: "private-sentinel" } },
  {
    "X-Test": { value: "private-sentinel", inherit: true },
    "x-test": { value: "other", inherit: false },
  },
]) {
  test(`invalid common headers are rejected without values: ${JSON.stringify(headers)}`, () => {
    expect(() => validateConfig({ app, server: { headers } })).toThrow(
      "server.headers",
    );
    try {
      validateConfig({ app, server: { headers } });
    } catch (error) {
      expect(String(error)).not.toContain("private-sentinel");
    }
  });
}

test("backend headers reject malformed fields and case-insensitive duplicates", () => {
  for (const headers of [
    { "Bad Name": "value" },
    { "X-Test": "bad\nvalue" },
    { "X-Test": "first", "x-test": "second" },
  ]) {
    expect(() =>
      validateConfig({
        app,
        backends: [{ from: "/api", to: "http://localhost", headers }],
      }),
    ).toThrow("backends.0.headers");
  }
});

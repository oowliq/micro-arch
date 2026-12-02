import { expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareChefConfig } from "../src/configuration/transform";
import { resolveChefConfig } from "../src/configuration/resolve";
import { validateConfig } from "../src/configuration/validation";

const context = {
  root: join(tmpdir(), "chef csp config"),
  configFile: "/chef.config.ts",
  command: "build",
  mode: "production",
  target: "standalone" as const,
  signal: new AbortController().signal,
  logger: { info() {}, warn() {}, error() {} },
};
const app = { scope: "test", name: "csp" };

test("CSP composes directives individually and replaces source lists", async () => {
  const config = await prepareChefConfig(
    {
      app,
      preset: {
        security: {
          csp: {
            reportOnly: true,
            directives: {
              imgSrc: ["https://old.example.com"],
              connectSrc: ["https://api.example.com"],
            },
          },
        },
      },
      security: { csp: { directives: { imgSrc: ["'self'"] } } },
    },
    context,
  );
  const resolved = resolveChefConfig(config, {}, context);
  expect(resolved.security.csp).toEqual({
    reportOnly: true,
    directives: {
      imgSrc: ["'self'"],
      connectSrc: ["https://api.example.com"],
    },
  });
  expect(Object.isFrozen(resolved.security)).toBe(true);
  expect(Object.isFrozen(resolved.security.csp)).toBe(true);
});

test("disabling and reenabling CSP discards inherited permissions", async () => {
  for (const csp of [true, {}]) {
    const config = await prepareChefConfig(
      {
        app,
        preset: {
          extends: { security: { csp: { directives: { imgSrc: ["*"] } } } },
          security: { csp: false },
        },
        security: { csp },
      },
      context,
    );
    expect(resolveChefConfig(config, {}, context).security.csp).toEqual(csp);
  }
  const disabled = await prepareChefConfig(
    { app, preset: { security: { csp: true } }, security: { csp: false } },
    context,
  );
  expect(resolveChefConfig(disabled, {}, context).security.csp).toBe(false);
  expect(resolveChefConfig({ app }, {}, context).security.csp).toBeUndefined();
});

test("CSP errors show paths without exposing source values", () => {
  try {
    validateConfig({
      app,
      security: {
        csp: { directives: { imgSrc: ["private-sentinel; script-src *"] } },
      },
    });
    throw new Error("Expected invalid source");
  } catch (error) {
    expect(String(error)).toContain("security.csp.directives.imgSrc");
    expect(String(error)).not.toContain("private-sentinel");
  }
});

test("transformers can set CSP after preset composition without mutating presets", async () => {
  const preset = { security: { csp: { directives: { imgSrc: ["'self'"] } } } };
  const config = await prepareChefConfig(
    {
      app,
      preset,
      configTransformers: [
        (values: import("../src/configuration/types").ChefConfigValues) => ({
          ...values,
          security: { csp: { reportOnly: true } },
        }),
      ],
    },
    context,
  );
  expect(resolveChefConfig(config, {}, context).security.csp).toEqual({
    reportOnly: true,
  });
  expect(preset.security.csp.directives.imgSrc).toEqual(["'self'"]);
});

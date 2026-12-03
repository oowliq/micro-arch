import { expect, test } from "bun:test";
import { createRegistry } from "@micro-chef/core";
import { createOpenApiPlugin } from "../src/index";

test("registers the command and automatic generation without resolving schemas", () => {
  let calls = 0;
  const registry = createRegistry();
  const plugin = createOpenApiPlugin({
    schema: () => {
      calls += 1;
      return "http://localhost/openapi.json";
    },
    outputDir: "src/api",
  });
  plugin.setup(registry.api(plugin.id));
  expect(registry.commands.has("openapi")).toBe(true);
  expect(registry.hooks.beforeCommand).toHaveLength(1);
  expect(calls).toBe(0);
});

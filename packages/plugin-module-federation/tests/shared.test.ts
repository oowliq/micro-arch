import { expect, test } from "bun:test";
import { assertRuntimeNotShared } from "../src/shared";

test("application runtime must not be shared by name, prefix or import alias", () => {
  for (const shared of [
    ["@micro-chef/runtime"],
    { "@micro-chef/runtime/": { singleton: true } },
    { alias: { import: "@micro-chef/runtime" } },
    [{ alias: { packageName: "@micro-chef/runtime" } }],
  ]) {
    expect(() => assertRuntimeNotShared(shared)).toThrow("@micro-chef/runtime");
  }
  expect(() =>
    assertRuntimeNotShared({ react: { singleton: true } }),
  ).not.toThrow();
});

import { expect, test } from "bun:test";
import { normalizeDeploymentPrefix, prefixDeploymentPath } from "../src/paths";

test("normalizes root and nested deployment prefixes", () => {
  for (const [prefix, expected] of [
    ["", ""],
    ["/", ""],
    ["/feature-42/", "/feature-42"],
    ["/team/task.3", "/team/task.3"],
  ]) {
    expect(normalizeDeploymentPrefix(prefix)).toBe(expected);
  }
});

test("rejects prefixes that are not unambiguous deployment paths", () => {
  for (const prefix of [
    "task",
    "//host",
    "/a//b",
    "/a/../b",
    "/a/./b",
    "/a?x",
    "/a#x",
    "/a%2fb",
    "/a\\b",
    "/a\n",
    "/a/<script>",
    "/__chef/remotes/archive",
    "/team/__chef/apps/layout/assets",
  ]) {
    expect(() => normalizeDeploymentPrefix(prefix)).toThrow();
  }
});

test("joins logical paths without losing query, fragment or trailing slash", () => {
  expect(
    prefixDeploymentPath("/feature-42", "/demo-layout/api/menu?q=%2F&x=1#item"),
  ).toBe("/feature-42/demo-layout/api/menu?q=%2F&x=1#item");
  expect(prefixDeploymentPath("/team/feature", "/")).toBe("/team/feature/");
  expect(prefixDeploymentPath("", "/api/")).toBe("/api/");
  expect(
    prefixDeploymentPath("/feature", "/api/%D1%82%D0%B5%D1%81%D1%82"),
  ).toBe("/feature/api/%D1%82%D0%B5%D1%81%D1%82");
});

test("rejects paths that can escape the deployment or change origin", () => {
  for (const path of [
    "",
    "api",
    "//other.test/api",
    "https://other.test/api",
    "/api/../../user",
    "/api/%2e%2e/user",
    "/api/%2F..%2Fuser",
    "/api\\..\\user",
    "/api\n/user",
    "/api/%00",
    "/api/%zz",
  ]) {
    expect(() => prefixDeploymentPath("/feature", path)).toThrow();
  }
});

import { expect, test } from "bun:test";
import { deploymentPath } from "../src/index";

test("uses the root deployment without a document", () => {
  expect(deploymentPath("/")).toBe("/");
  expect(deploymentPath("/api?q=%2F#item")).toBe("/api?q=%2F#item");
});

import { expect, test } from "bun:test";
import { deploymentPath } from "../src/index";

test("does not silently fall back to another deployment without a document", () => {
  expect(() => deploymentPath("/api")).toThrow("контекст стенда");
});

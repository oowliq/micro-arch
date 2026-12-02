import { expect, test } from "bun:test";
import { normalizeBackends } from "../src/backend-config";

test("backend normalization preserves attributes alongside normalized routes", () => {
  expect(
    normalizeBackends([
      {
        from: "/api/",
        to: "http://localhost:8080",
        attributes: { service: "catalog", empty: "" },
      },
    ]),
  ).toEqual([
    {
      from: "/api",
      to: "http://localhost:8080",
      attributes: { service: "catalog", empty: "" },
    },
  ]);
});

test("backend attributes require a dictionary of strings", () => {
  for (const attributes of [
    null,
    [],
    "invalid",
    { tag: 42 },
    { tag: false },
    { tag: null },
    { tag: undefined },
    { tag: ["private-sentinel"] },
  ]) {
    expect(() =>
      normalizeBackends([
        { from: "/api", to: "http://localhost:8080", attributes },
      ]),
    ).toThrow("backends.0.attributes");
  }
});

import { afterEach, expect, test } from "bun:test";
import { overrideUrls } from "../src";

const key = "CHEF_OVERRIDE_URL_TEST_SERVICE";
const original = process.env[key];
const attributes = { name: "test-service" };
const backend = {
  from: "/api",
  to: "https://api.example.com",
  headers: { "X-Test": "1" },
  attributes,
};
const remote = {
  name: "@demo/widgets",
  entry: "/widgets/mf-manifest.json",
  serverProxy: { credentials: false },
  attributes,
};

afterEach(() => {
  if (original === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = original;
  }
});

test("overrides only the backend target with Federation disabled", () => {
  const to = "http://localhost:8080/v2";
  process.env[key] = `  ${to} `;

  expect(overrideUrls({ backends: [backend], federation: false })).toEqual({
    backends: [{ ...backend, to }],
    federation: false,
  });
  expect(backend.to).toBe("https://api.example.com");
});

test("replaces the full manifest entry and preserves other remote settings", () => {
  const entry = "https://cdn.example.com/custom/manifest.json?v=2";
  process.env[key] = entry;
  const federation = {
    devOrigin: "https://apps.example.com",
    remotes: ["@demo/other", remote],
  };

  expect(overrideUrls({ federation })).toEqual({
    federation: {
      ...federation,
      remotes: ["@demo/other", { ...remote, entry }],
    },
  });
  expect(remote.entry).toBe("/widgets/mf-manifest.json");
});

test("ignores missing and blank overrides", () => {
  const config = { backends: [backend], federation: { remotes: [remote] } };

  delete process.env[key];
  expect(overrideUrls(config)).toEqual(config);
  process.env[key] = "";
  expect(overrideUrls(config)).toEqual(config);
  process.env[key] = "   ";
  expect(overrideUrls(config)).toEqual(config);
});

test("uses only the local name attribute", () => {
  process.env[key] = "https://other.example.com/manifest.json";
  const config = {
    attributes,
    app: { name: "test-service", attributes },
    backends: [
      { from: "/api", to: backend.to },
      { ...backend, from: "/other", attributes: { name: " " } },
    ],
    federation: {
      remotes: [{ name: "@demo/test-service", entry: remote.entry }],
    },
  };

  expect(overrideUrls(config)).toEqual(config);
  expect(overrideUrls({})).toEqual({});
});

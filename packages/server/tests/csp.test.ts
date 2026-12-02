import { expect, test } from "bun:test";
import { createCspHeader, cspSchema } from "../src/csp";

test("CSP defaults restrict resources and can be disabled", () => {
  expect(createCspHeader(false)).toBeUndefined();
  expect(createCspHeader(undefined)).toBeUndefined();
  expect(createCspHeader(true)).toEqual({
    name: "Content-Security-Policy",
    value:
      "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  });
});

test("directives replace defaults, empty lists deny and reportOnly selects the header", () => {
  const header = createCspHeader({
    reportOnly: true,
    directives: {
      imgSrc: ["https://images.example.com"],
      scriptSrc: [],
      upgradeInsecureRequests: true,
    },
  });
  expect(header?.name).toBe("Content-Security-Policy-Report-Only");
  expect(header?.value).toContain("img-src https://images.example.com;");
  expect(header?.value).toContain("script-src 'none';");
  expect(header?.value).toContain("object-src 'none';");
  expect(header?.value).toEndWith("upgrade-insecure-requests");
});

test("dev exceptions never widen explicit lists or production defaults", () => {
  const development = { websocketUrl: "ws://localhost:3000/rsbuild-hmr" };
  expect(createCspHeader(true, development)?.value).toContain(
    "connect-src 'self' ws://localhost:3000/rsbuild-hmr;",
  );
  expect(createCspHeader(true, development)?.value).toContain(
    "style-src 'self' 'unsafe-inline';",
  );
  const explicit = createCspHeader(
    { directives: { connectSrc: [], styleSrc: ["'self'"] } },
    development,
  );
  expect(explicit?.value).toContain("connect-src 'none';");
  expect(explicit?.value).not.toContain("unsafe-inline");
  expect(createCspHeader(true)?.value).not.toMatch(/ws:|unsafe-/);
});

test("schema rejects header injection, malformed lists and unknown directives", () => {
  for (const source of [
    "",
    " ",
    "https://example.com; script-src *",
    "https://example.com,",
    "https://example.com\r\nX-Test: yes",
    "https://example.com\0",
  ]) {
    expect(
      cspSchema.safeParse({ directives: { imgSrc: [source] } }).success,
    ).toBe(false);
  }
  expect(
    cspSchema.safeParse({ directives: { imgSrc: ["'none'", "'self'"] } })
      .success,
  ).toBe(false);
  expect(cspSchema.safeParse({ directives: { typo: [] } }).success).toBe(false);
  expect(
    cspSchema.safeParse({
      directives: { imgSrc: ["'self'", "data:", "https://*.example.com:8443"] },
    }).success,
  ).toBe(true);
});

test("none cannot be combined with sources regardless of keyword casing", () => {
  expect(
    cspSchema.safeParse({ directives: { imgSrc: ["'NoNe'", "'self'"] } })
      .success,
  ).toBe(false);
});

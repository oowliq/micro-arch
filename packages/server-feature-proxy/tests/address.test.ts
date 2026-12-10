import { expect, test } from "bun:test";
import { requestOrigin, withoutDeployment } from "../src/address";

test("external authority supports TLS, ports and IPv6 without forwarding lists", () => {
  expect(
    requestOrigin(
      new Request("http://internal.test/path", {
        headers: {
          "x-forwarded-host": "apps.example.com:8443",
          "x-forwarded-proto": "https",
        },
      }),
    ),
  ).toBe("https://apps.example.com:8443");
  expect(requestOrigin(new Request("http://[::1]:8080/path"))).toBe(
    "http://[::1]:8080",
  );
  for (const host of [
    "evil.test/path",
    "user:password@evil.test",
    "one.test,two.test",
    "evil.test?token=secret",
    "evil.test#fragment",
  ]) {
    expect(() =>
      requestOrigin(
        new Request("http://internal.test/path", {
          headers: { "x-forwarded-host": host },
        }),
      ),
    ).toThrow();
  }
  expect(() =>
    requestOrigin(
      new Request("http://internal.test/path", {
        headers: { "x-forwarded-proto": "https,http" },
      }),
    ),
  ).toThrow();
});

test("deployment removal respects full prefix and segment boundaries", () => {
  expect(withoutDeployment("/teams/feature-42/a", "/teams/feature-42")).toBe(
    "/a",
  );
  expect(withoutDeployment("/teams/feature-42", "/teams/feature-42")).toBe("");
  expect(withoutDeployment("/teams/feature-420/a", "/teams/feature-42")).toBe(
    "/teams/feature-420/a",
  );
});

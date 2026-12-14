import { expect, test } from "bun:test";
import { resolveAppUrl } from "../src/app-url";

test("application URLs keep their own origin and mount on deep host pages", () => {
  for (const [assetBase, expected] of [
    ["http://localhost:3001/", "http://localhost:3001/backend-env?q=1#result"],
    [
      "http://localhost:3001/static/js/../../",
      "http://localhost:3001/backend-env?q=1#result",
    ],
    ["/demo-layout/", "https://apps.test/demo-layout/backend-env?q=1#result"],
    [
      "/feature-42/demo-layout/",
      "https://apps.test/feature-42/demo-layout/backend-env?q=1#result",
    ],
  ]) {
    expect(
      resolveAppUrl("/backend-env?q=1#result", {
        assetBase,
        automaticAssets: true,
        pageUrl: "https://apps.test/demo-shell/nested/page",
      }),
    ).toBe(expected);
  }
});

test("explicit server URLs are independent of CDN assets", () => {
  expect(
    resolveAppUrl("/api/", {
      assetBase: "https://cdn.test/static/",
      automaticAssets: false,
      publicUrl: "https://api.test/app",
      deploymentPrefix: "/feature",
    }),
  ).toBe("https://api.test/app/api/");
  expect(
    resolveAppUrl("/api", {
      automaticAssets: false,
      publicUrl: "/app",
      deploymentPrefix: "/feature",
      pageUrl: "https://apps.test/nested/page",
    }),
  ).toBe("https://apps.test/feature/app/api");
  expect(() =>
    resolveAppUrl("/api", {
      automaticAssets: false,
      assetBase: "https://cdn.test/",
    }),
  ).toThrow("server.publicUrl");
});

test("legacy local hosts route remote APIs through their own proxy mount", () => {
  for (const origin of [
    "http://localhost",
    "https://localhost",
    "http://localhost:3050",
    "https://localhost:3050",
    "http://127.0.0.1:3050",
    "http://[::1]:3050",
  ]) {
    for (const legacyHostBasePath of ["/demo-shell", "/demo-shell/", "/"]) {
      const context = {
        assetBase: "https://apps.test:8443/demo-layout/static/js/../../",
        automaticAssets: true,
        pageUrl: `${origin}/demo-shell/nested/page`,
        legacyHostBasePath,
      };
      expect(resolveAppUrl("/api/events?q=1#result", context)).toBe(
        `${origin}${legacyHostBasePath.replace(/\/$/, "")}/demo-layout/api/events?q=1#result`,
      );
    }
  }
});

test("legacy proxy compatibility preserves explicit servers, resources and existing local URLs", () => {
  const context = {
    assetBase: "https://apps.test/demo-layout/",
    automaticAssets: true,
    pageUrl: "http://localhost:3050/demo-shell/nested/page",
    legacyHostBasePath: "/demo-shell",
  };
  expect(
    resolveAppUrl("/api", { ...context, publicUrl: "https://api.test/app" }),
  ).toBe("https://api.test/app/api");
  expect(resolveAppUrl("/api", { ...context, resource: true })).toBe(
    "https://apps.test/demo-layout/api",
  );
  expect(
    resolveAppUrl("/api", {
      ...context,
      assetBase: "http://localhost:3050/demo-shell/demo-layout/",
    }),
  ).toBe("http://localhost:3050/demo-shell/demo-layout/api");
  expect(
    resolveAppUrl("/api", { ...context, pageUrl: "https://host.test/shell/" }),
  ).toBe("https://apps.test/demo-layout/api");
  expect(
    resolveAppUrl("/api", { ...context, legacyHostBasePath: undefined }),
  ).toBe("https://apps.test/demo-layout/api");
});

test("legacy proxy prefixes cannot redirect APIs or escape their local mount", () => {
  for (const legacyHostBasePath of [
    "//other.test",
    "https://other.test",
    "/../shell",
    "/%2e%2e/shell",
    "/shell?target=other",
    "/shell#fragment",
    "/shell\\other",
    "/shell/__chef",
  ]) {
    const context = {
      assetBase: "https://apps.test/demo-layout/",
      automaticAssets: true,
      pageUrl: "http://localhost:3050/demo-shell/",
      legacyHostBasePath,
    };
    expect(() => resolveAppUrl("/api", context)).toThrow();
  }
});

test("remote server proxy uses its separate route and readonly proxy rejects application API", () => {
  const context = {
    automaticAssets: true,
    pageUrl: "https://apps.test/",
    assetBase: "/feature/shell/__chef/apps/demo-layout/assets/",
  };
  expect(resolveAppUrl("/api", context)).toBe(
    "https://apps.test/feature/shell/__chef/apps/demo-layout/server/api",
  );
  const readonly = {
    ...context,
    assetBase: "/feature/shell/__chef/remotes/demo-layout/",
  };
  expect(() => resolveAppUrl("/api", readonly)).toThrow("serverProxy");
  expect(() => resolveAppUrl("/chef-runtime.json", readonly)).toThrow(
    "serverProxy",
  );

  expect(
    resolveAppUrl("/__chef/apps/profile/assets/mf-manifest.json", {
      ...context,
      resource: true,
    }),
  ).toBe(
    "https://apps.test/feature/shell/__chef/apps/demo-layout/server/__chef/apps/profile/assets/mf-manifest.json",
  );
  expect(() =>
    resolveAppUrl("/api", {
      ...context,
      assetBase: "/__chef/remotes/outer/__chef/apps/inner/assets/",
    }),
  ).toThrow("serverProxy");
});

test("application paths cannot escape the owning server or leak invalid bases", () => {
  const context = {
    automaticAssets: true,
    assetBase: "https://apps.test/app/",
  };
  expect(resolveAppUrl("/urn:item?q=1", context)).toBe(
    "https://apps.test/app/urn:item?q=1",
  );
  for (const path of [
    "api",
    "//other.test/api",
    "/../api",
    "/%2e%2e/api",
    "/%2f../api",
    "/api\\other",
    "/api\n",
    "/%zz",
  ]) {
    expect(() => resolveAppUrl(path, context)).toThrow();
  }
  for (const publicUrl of [
    "https://user:private-sentinel@api.test/",
    "https://api.test/?private-sentinel",
    "file:///private-sentinel",
    "//private-sentinel",
    "/app/../private-sentinel",
  ]) {
    expect(() => resolveAppUrl("/api", { ...context, publicUrl })).toThrow();
    try {
      resolveAppUrl("/api", { ...context, publicUrl });
    } catch (error) {
      expect(String(error)).not.toContain("private-sentinel");
    }
  }
});

import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { expect, test } from "bun:test";
import {
  readDeploymentPrefix,
  transformDeploymentHtml,
} from "../src/deployment";

test("legacy main MFE path uses only the deployment prefix, independently of the host mount", async () => {
  for (const [base, deployment, app, expected] of [
    ["/", "", "", "/"],
    ["/shell", "", "", "/"],
    ["/", "/feature-42", "", "/feature-42"],
    ["/", "", "/shell", "/"],
    ["/app", "/team/feature-42", "/shell", "/team/feature-42"],
  ]) {
    const response = new Response(
      `<meta name="chef-deployment-prefix" content=""><script data-chef-asset data-chef-main-mfe-base-path="/" src="${base.replace(/\/$/, "")}/bootstrap.js"></script>`,
      { headers: { "content-type": "text/html" } },
    );
    const html = await transformDeploymentHtml(
      response,
      deployment,
      app,
    ).text();
    expect(html).toContain(`data-chef-main-mfe-base-path="${expected}"`);
    expect(html).toContain(`content="${deployment}"`);
    expect(html).toContain(
      `src="${deployment}${app}${base.replace(/\/$/, "")}/bootstrap.js"`,
    );
  }
});

test("application prefix rewrites only managed assets and leaves deployment context independent", async () => {
  const response = new Response(
    '<meta name="chef-deployment-prefix" content=""><script data-chef-asset src="/static/app.js"></script><link data-chef-asset href="/static/app.css"><script src="/other/app.js"></script>',
    { headers: { "content-type": "text/html" } },
  );
  const html = await transformDeploymentHtml(
    response,
    "/feature",
    "/shell",
  ).text();
  expect(html).toContain('content="/feature"');
  expect(html).toContain('src="/feature/shell/static/app.js"');
  expect(html).toContain('href="/feature/shell/static/app.css"');
  expect(html).toContain('src="/other/app.js"');
});

test("prepares runtime context and local assets without changing external URLs", async () => {
  const response = new Response(
    '<html><head><meta name="chef-deployment-prefix" content=""><link data-chef-asset rel="stylesheet" href="/demo/static/app.css?v=1"><script data-chef-asset src="/demo/static/app.js" defer></script><script src="https://cdn.example.test/app.js"></script><link href="//cdn.example.test/app.css" rel="stylesheet"></head><body>unchanged /demo/path</body></html>',
    {
      headers: {
        "content-type": "text/html",
        "cache-control": "public,max-age=31536000,immutable",
        etag: "old",
        "content-length": "999",
      },
    },
  );
  const transformed = transformDeploymentHtml(response, "/feature-42");
  const html = await transformed.text();
  expect(html).toContain('name="chef-deployment-prefix" content="/feature-42"');
  expect(html).toContain('href="/feature-42/demo/static/app.css?v=1"');
  expect(html).toContain('src="/feature-42/demo/static/app.js"');
  expect(html).toContain('src="https://cdn.example.test/app.js"');
  expect(html).toContain('href="//cdn.example.test/app.css"');
  expect(html).toContain("unchanged /demo/path");
  expect(transformed.headers.get("cache-control")).toBe("no-store");
  expect(transformed.headers.has("etag")).toBe(false);
  expect(transformed.headers.has("content-length")).toBe(false);
});

test("does not reinterpret JSON or JavaScript responses as HTML", async () => {
  const response = new Response('{"path":"/api"}', {
    headers: { "content-type": "application/json" },
  });
  expect(transformDeploymentHtml(response, "/feature")).toBe(response);
});

test("rewrites gzip, deflate and Brotli HTML without obsolete encoding headers", async () => {
  const html =
    '<meta name="chef-deployment-prefix" content=""><script data-chef-asset src="/app.js"></script>';
  for (const [encoding, compress] of [
    ["gzip", gzipSync],
    ["deflate", deflateSync],
    ["br", brotliCompressSync],
  ] as const) {
    const response = new Response(compress(html), {
      headers: { "content-type": "text/html", "content-encoding": encoding },
    });
    const transformed = transformDeploymentHtml(response, "/feature");
    expect(await transformed.text()).toContain('src="/feature/app.js"');
    expect(transformed.headers.has("content-encoding")).toBe(false);
  }
});

test("rejects invalid server prefixes without disclosing their value", () => {
  const previous = process.env.CHEF_DEPLOYMENT_PREFIX;
  try {
    process.env.CHEF_DEPLOYMENT_PREFIX = "/team/feature/";
    expect(readDeploymentPrefix()).toBe("/team/feature");
    process.env.CHEF_DEPLOYMENT_PREFIX = "/invalid?private-value";
    expect(() => readDeploymentPrefix()).toThrow(
      "CHEF_DEPLOYMENT_PREFIX: некорректный префикс стенда",
    );
  } finally {
    if (previous === undefined) {
      delete process.env.CHEF_DEPLOYMENT_PREFIX;
    } else {
      process.env.CHEF_DEPLOYMENT_PREFIX = previous;
    }
  }
});

test("HEAD keeps no body while receiving deployment-specific cache headers", async () => {
  const response = transformDeploymentHtml(
    new Response(null, { headers: { "content-type": "text/html" } }),
    "/feature",
  );
  expect(await response.text()).toBe("");
  expect(response.headers.get("cache-control")).toBe("no-store");
});

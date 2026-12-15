import { expect, test } from "bun:test";
import { createResourceProxyHandler } from "@micro-chef/server";
import { resolveProxiedRemotes } from "../src/remotes";

const logger = { info() {}, warn() {}, error() {}, debug() {} };

test("object remotes without entry use the scoped manifest and keep proxy options", () => {
  const [remote] = resolveProxiedRemotes(
    {
      devOrigin: "https://apps.test",
      remotes: [{ name: "@demo/layout", serverProxy: { credentials: false } }],
    },
    "dev",
  );

  expect(remote.upstream).toBe(
    "https://apps.test/demo-layout/mf-manifest.json",
  );
  expect(remote.server).toMatchObject({
    publicPath: "/demo-layout",
    credentials: false,
  });
});

test("dev automatically proxies each remote server and exposes its public mount", () => {
  const remotes = resolveProxiedRemotes(
    {
      devOrigin: "https://apps.test",
      remotes: [
        "@demo/layout",
        {
          name: "@demo/root",
          entry: "https://other.test/mf-manifest.json",
          serverProxy: { credentials: false },
        },
      ],
    },
    "dev",
  );
  expect(remotes[0].prefix).toBe("/__chef/apps/demo-layout/assets/");
  expect(remotes[0].server).toEqual({
    prefix: "/__chef/apps/demo-layout/server/",
    publicPath: "/demo-layout",
    credentials: true,
  });
  expect(remotes[1].server).toEqual({
    prefix: "/__chef/apps/demo-root/server/",
    publicPath: "/demo-root",
    credentials: false,
  });
  expect(
    resolveProxiedRemotes({
      devOrigin: "https://apps.test",
      remotes: ["@demo/layout"],
    })[0].server,
  ).toBeUndefined();
});

test("dev rejects ambiguous public mounts while allowing nested remote paths", () => {
  expect(() =>
    resolveProxiedRemotes(
      {
        remotes: [
          {
            name: "@demo/first",
            entry: "https://first.test/shared/mf-manifest.json",
          },
          {
            name: "@demo/second",
            entry: "https://second.test/shared/mf-manifest.json",
          },
        ],
      },
      "dev",
    ),
  ).toThrow("публичный путь");
  expect(
    resolveProxiedRemotes(
      {
        devOrigin: "https://apps.test",
        remotes: [
          { name: "@demo/first", entry: "/parent/mf-manifest.json" },
          { name: "@demo/second", entry: "/parent/child/mf-manifest.json" },
        ],
      },
      "dev",
    ).length,
  ).toBe(2);
});

test("server proxy requires explicit opt-in and uses separate asset and API routes", () => {
  const [remote] = resolveProxiedRemotes({
    remotes: [
      {
        name: "@test/layout",
        entry: "https://apps.test/layout/mf-manifest.json",
        serverProxy: {},
      },
    ],
  });
  expect(remote.prefix).toBe("/__chef/apps/test-layout/assets/");
  expect(remote.server).toEqual({
    prefix: "/__chef/apps/test-layout/server/",
    credentials: false,
  });
});

test("development remotes reject names that produce the same proxy path", () => {
  expect(() =>
    resolveProxiedRemotes({
      devOrigin: "https://common.example",
      remotes: ["@test-tools/catalog", "@test/tools-catalog"],
    }),
  ).toThrow(/путь прокси/);
});

test("development remotes use the common origin unless entry is absolute", () => {
  const remotes = resolveProxiedRemotes({
    devOrigin: "https://common.example",
    remotes: [
      "@test/catalog",
      { name: "@test/custom", entry: "/custom/manifest.json?v=2" },
      { name: "@test/local", entry: "http://localhost:3002/mf-manifest.json" },
    ],
  });
  expect(remotes.map((remote) => remote.upstream)).toEqual([
    "https://common.example/test-catalog/mf-manifest.json",
    "https://common.example/custom/manifest.json?v=2",
    "http://localhost:3002/mf-manifest.json",
  ]);
  expect(remotes.map((remote) => remote.entry)).toEqual([
    "/__chef/remotes/test-catalog/mf-manifest.json",
    "/__chef/remotes/test-custom/manifest.json?v=2",
    "/__chef/remotes/test-local/mf-manifest.json",
  ]);
  expect(() => resolveProxiedRemotes({ remotes: ["@test/missing"] })).toThrow(
    /devOrigin/,
  );
});

test("proxy serves configured remote resources without restricting manifest public paths", async () => {
  const requests: string[] = [];
  let streamCancelled = false;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push(url.pathname + url.search);
      if (url.pathname.endsWith("zstd-manifest.json")) {
        return new Response(
          new Uint8Array(
            Bun.zstdCompressSync(
              JSON.stringify({ metaData: { publicPath: "auto" } }),
            ),
          ),
          {
            headers: {
              "content-encoding": "zstd",
              "content-type": "application/json",
            },
          },
        );
      }
      if (url.pathname.endsWith("cached.js")) {
        return new Response(null, { status: 304 });
      }
      if (url.pathname.endsWith("manifest.json")) {
        return Response.json({ metaData: { publicPath: "auto" } });
      }
      if (url.pathname.endsWith("custom.json")) {
        return Response.json({
          metaData: JSON.parse(url.searchParams.get("metadata") ?? "{}"),
        });
      }
      if (url.pathname.endsWith("stream.js")) {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("first"));
            },
            cancel() {
              streamCancelled = true;
            },
          }),
        );
      }
      if (url.pathname.endsWith("zstd.js")) {
        const body = Bun.zstdCompressSync(
          'export const compressed = "correct";',
        );
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(body);
              controller.close();
            },
          }),
          {
            headers: {
              "content-encoding": "zstd",
              "content-type": "text/javascript",
            },
          },
        );
      }
      if (url.pathname.endsWith("gzip.js")) {
        const body = Bun.gzipSync('export const compressed = "correct";');
        return new Response(body, {
          headers: {
            "content-encoding": "gzip",
            "content-length": String(body.length),
            "content-type": "text/javascript",
          },
        });
      }
      if (url.pathname.endsWith("redirect.js")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://elsewhere.example/private-sentinel" },
        });
      }
      if (url.pathname.endsWith("missing.js")) {
        return new Response("missing", { status: 404 });
      }
      return new Response("export const value = 42;", {
        headers: { "content-type": "text/javascript" },
      });
    },
  });
  const origin = `http://127.0.0.1:${upstream.port}`;
  const remotes = resolveProxiedRemotes({
    remotes: [
      { name: "@test/remote", entry: `${origin}/nested/manifest.json` },
      { name: "@test/custom", entry: `${origin}/custom.json` },
      { name: "@test/compressed", entry: `${origin}/zstd-manifest.json` },
    ],
  });
  const errors: string[] = [];
  const proxy = createResourceProxyHandler(remotes, {
    ...logger,
    error(message) {
      errors.push(message);
    },
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      return (
        (await proxy(request)) ?? new Response("unmatched", { status: 404 })
      );
    },
  });
  const host = `http://127.0.0.1:${server.port}`;
  const prefix = "/__chef/remotes/test-remote/";
  try {
    expect((await fetch(host + remotes[0].entry)).status).toBe(200);
    expect((await fetch(`${host}${prefix}cached.js`)).status).toBe(304);
    const compressedManifest = await fetch(host + remotes[2].entry);
    expect(compressedManifest.headers.get("content-encoding")).toBe("zstd");
    expect(await compressedManifest.json()).toMatchObject({
      metaData: { publicPath: "auto" },
    });
    const script = await fetch(`${host}${prefix}chunk.js?v=2`);
    expect(await script.text()).toContain("value = 42");
    expect(requests).toContain("/nested/chunk.js?v=2");
    const zstd = await fetch(`${host}${prefix}zstd.js`, { decompress: false });
    expect(new Uint8Array(await zstd.arrayBuffer())).toEqual(
      new Uint8Array(
        Bun.zstdCompressSync('export const compressed = "correct";'),
      ),
    );
    const compressed = await fetch(`${host}${prefix}gzip.js`);
    expect(await compressed.text()).toBe(
      'export const compressed = "correct";',
    );
    expect(compressed.headers.get("content-encoding")).toBe("gzip");
    await fetch(`${host}${prefix}http://127.0.0.1:${upstream.port}/escape.js`);
    expect(requests).toContain(
      `/nested/http://127.0.0.1:${upstream.port}/escape.js`,
    );
    expect(
      (await fetch(host + remotes[0].entry, { method: "HEAD" })).status,
    ).toBe(200);
    expect((await fetch(`${host}${prefix}missing.js`)).status).toBe(404);
    expect(
      (await fetch(`${host}${prefix}redirect.js`, { redirect: "manual" }))
        .status,
    ).toBe(502);
    for (const metaData of [
      { publicPath: "https://cdn.example/" },
      { publicPath: "/assets/" },
      { getPublicPath: 'return "https://cdn.example/";' },
      {},
    ]) {
      const entry = new URL(host + remotes[1].entry);
      entry.searchParams.set("metadata", JSON.stringify(metaData));
      const manifest = await fetch(entry);
      expect(manifest.status).toBe(200);
      expect(await manifest.json()).toEqual({ metaData });
    }
    expect(errors.join(" ")).not.toContain("assetPrefix");
    expect(errors.join(" ")).not.toContain("private-sentinel");
    expect(
      (await fetch(`${host}${prefix}chunk.js`, { method: "POST" })).status,
    ).toBe(405);
    const before = requests.length;
    expect((await fetch(`${host}${prefix}%2f..%2fprivate.js`)).status).toBe(
      400,
    );
    expect(
      (await fetch(`${host}/__chef/remotes/test-unknown/chunk.js`)).status,
    ).toBe(404);
    expect(requests.length).toBe(before);
    const cancelled = new AbortController();
    const streamed = await fetch(`${host}${prefix}stream.js`, {
      signal: cancelled.signal,
    });
    const first = await streamed.body?.getReader().read();
    expect(new TextDecoder().decode(first?.value)).toBe("first");
    cancelled.abort();
    const deadline = Date.now() + 2000;
    while (!streamCancelled && Date.now() < deadline) {
      await Bun.sleep(10);
    }
    expect(streamCancelled).toBe(true);
    upstream.stop(true);
    expect((await fetch(host + remotes[0].entry)).status).toBe(502);
  } finally {
    upstream.stop(true);
    server.stop(true);
  }
});

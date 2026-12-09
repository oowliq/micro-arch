import { expect, test } from "bun:test";
import { createResourceProxyHandler } from "../src/resource-proxy";
import { brotliCompressSync } from "node:zlib";

const logger = { info() {}, warn() {}, error() {} };

test("manifest observation decodes compression, preserves JSON bytes and disables cached discovery", async () => {
  const json = '{ "remotes": [], "metaData": { "publicPath": "auto" } }';
  const bodies = {
    gzip: Bun.gzipSync(json),
    br: brotliCompressSync(json),
    zstd: new Uint8Array(Bun.zstdCompressSync(json)),
  };
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      expect(request.headers.has("cookie")).toBe(false);
      expect(request.headers.has("authorization")).toBe(false);
      expect(request.headers.has("if-none-match")).toBe(false);
      const encoding = new URL(request.url).pathname.split(
        "/",
      )[1] as keyof typeof bodies;
      return new Response(bodies[encoding], {
        headers: {
          "content-encoding": encoding,
          "content-length": String(bodies[encoding].byteLength),
          "cache-control": "public,max-age=3600",
          etag: '"original"',
          "set-cookie": "secret=1",
        },
      });
    },
  });
  try {
    for (const encoding of Object.keys(bodies)) {
      let observed = 0;
      const handle = createResourceProxyHandler(
        [
          {
            name: "@demo/a",
            prefix: "/proxy/",
            upstream: `${upstream.url.origin}/${encoding}/manifest.json`,
          },
        ],
        logger,
        (manifest) => {
          expect(manifest).toEqual({
            remotes: [],
            metaData: { publicPath: "auto" },
          });
          observed++;
        },
      );
      const response = await handle(
        new Request("http://local.test/proxy/manifest.json", {
          headers: {
            cookie: "secret=local",
            authorization: "Bearer local",
            "if-none-match": '"original"',
          },
        }),
      );
      expect(response?.status).toBe(200);
      expect(observed).toBe(1);
      expect(await response?.text()).toBe(json);
      expect(response?.headers.get("cache-control")).toBe("no-store");
      for (const header of [
        "content-encoding",
        "content-length",
        "etag",
        "set-cookie",
      ]) {
        expect(response?.headers.has(header)).toBe(false);
      }
    }
  } finally {
    upstream.stop(true);
  }
});

test("invalid and oversized manifests fail without observation or leaking their content", async () => {
  const errors: string[] = [];
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/missing.json") {
        return new Response("missing", { status: 404 });
      }
      return new Response(
        path === "/large.json"
          ? " ".repeat(2 * 1024 * 1024 + 1)
          : "private-sentinel-invalid-json",
      );
    },
  });
  try {
    for (const file of ["invalid.json", "large.json", "missing.json"]) {
      let observed = false;
      const handle = createResourceProxyHandler(
        [
          {
            name: "@demo/a",
            prefix: "/proxy/",
            upstream: `${upstream.url.origin}/${file}`,
          },
        ],
        {
          ...logger,
          error(message) {
            errors.push(message);
          },
        },
        () => {
          observed = true;
        },
      );
      const response = await handle(
        new Request(`http://local.test/proxy/${file}`),
      );
      expect(response?.status).toBe(file === "missing.json" ? 404 : 502);
      expect(await response?.text()).not.toContain("private-sentinel");
      expect(observed).toBe(false);
    }
    expect(errors.join(" ")).not.toContain("private-sentinel");
  } finally {
    upstream.stop(true);
  }
});

test("resource proxies isolate credentials, preserve bytes and reject unsafe paths and redirects", async () => {
  const requests: string[] = [];
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push(url.pathname + url.search);

      if (url.pathname.endsWith("redirect.js")) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://private.example/" },
        });
      }
      if (url.pathname.endsWith("cached.js")) {
        return new Response(null, { status: 304 });
      }
      if (url.pathname.endsWith("compressed.js")) {
        return new Response(Bun.gzipSync("compressed"), {
          headers: { "content-encoding": "gzip" },
        });
      }

      return Response.json(
        {
          cookie: request.headers.get("cookie"),
          authorization: request.headers.get("authorization"),
          path: url.pathname,
          query: url.search,
        },
        {
          headers: {
            "set-cookie": "upstream=secret",
            "x-resource": "yes",
            connection: "x-hop",
            "x-hop": "remove",
          },
        },
      );
    },
  });
  const errors: string[] = [];
  const prefix = "http://chef.test/__chef/remotes/test-remote/";
  const proxy = createResourceProxyHandler(
    [
      {
        name: "@test/remote",
        prefix: "/__chef/remotes/test-remote/",
        upstream: `${upstream.url.origin}/nested/manifest.json`,
      },
    ],
    {
      ...logger,
      error(message) {
        errors.push(message);
      },
    },
  );
  const get = (path: string, method = "GET") =>
    proxy(new Request(prefix + path, { method }));

  try {
    const response = await proxy(
      new Request(`${prefix}chunk.js?q=a%2Fb`, {
        headers: { cookie: "session=secret", authorization: "Bearer secret" },
      }),
    );
    expect(await response?.json()).toEqual({
      cookie: null,
      authorization: null,
      path: "/nested/chunk.js",
      query: "?q=a%2Fb",
    });
    expect(response?.headers.has("set-cookie")).toBe(false);
    expect(response?.headers.has("connection")).toBe(false);
    expect(response?.headers.has("x-hop")).toBe(false);
    expect(response?.headers.get("x-resource")).toBe("yes");
    const compressed = await get("compressed.js");
    expect(compressed?.headers.get("content-encoding")).toBe("gzip");
    expect(await compressed?.bytes()).toEqual(Bun.gzipSync("compressed"));
    expect((await get("cached.js"))?.status).toBe(304);
    expect((await get("redirect.js"))?.status).toBe(502);
    expect(errors.join(" ")).not.toContain("private.example");
    const head = await get("chunk.js", "HEAD");
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe("");
    const count = requests.length;
    const post = await get("chunk.js", "POST");
    expect(post?.status).toBe(405);
    expect(post?.headers.get("allow")).toBe("GET, HEAD");
    for (const path of ["", "%2Fprivate.js", "%5Cprivate.js", "%zz.js"]) {
      expect((await get(path))?.status).toBe(400);
    }
    expect(
      await proxy(
        new Request(
          "http://chef.test/__chef/remotes/test-remote-neighbor/chunk.js",
        ),
      ),
    ).toBeUndefined();
    expect(requests.length).toBe(count);
    await get("http://other.example/chunk.js");
    expect(requests.at(-1)).toBe("/nested/http://other.example/chunk.js");
    upstream.stop(true);
    expect((await get("chunk.js"))?.status).toBe(502);
  } finally {
    upstream.stop(true);
  }
});

test("resource proxy streams cancel the upstream when the client disconnects", async () => {
  let cancelled = false;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("first"));
          },
          cancel() {
            cancelled = true;
          },
        }),
      );
    },
  });
  const handler = createResourceProxyHandler(
    [
      {
        name: "@test/remote",
        prefix: "/remote/",
        upstream: `${upstream.url.origin}/manifest.json`,
      },
    ],
    logger,
  );
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      return (await handler(request)) ?? new Response(null, { status: 404 });
    },
  });
  try {
    const controller = new AbortController();
    const response = await fetch(`${server.url.origin}/remote/chunk.js`, {
      signal: controller.signal,
    });
    const first = await response.body?.getReader().read();
    expect(new TextDecoder().decode(first?.value)).toBe("first");
    controller.abort();
    const deadline = Date.now() + 2000;
    while (!cancelled && Date.now() < deadline) {
      await Bun.sleep(10);
    }
    expect(cancelled).toBe(true);
  } finally {
    server.stop(true);
    upstream.stop(true);
  }
});

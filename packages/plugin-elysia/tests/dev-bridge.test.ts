import { expect, test } from "bun:test";
import type { Elysia } from "elysia";
import type {
  DevelopmentBridge,
  CspHeader,
  ServerHeaders,
} from "@micro-chef/server";
import { startDevelopment } from "../src/dev";

async function startBridge(
  middlewares: DevelopmentBridge["middlewares"],
  csp?: CspHeader,
  headers?: ServerHeaders,
) {
  let application: Elysia | undefined;
  const server = await startDevelopment(
    { host: "127.0.0.1", port: 0, headers },
    {
      command: "dev",
      mode: "development",
      options: {},
      logger: { info() {}, warn() {}, error() {} },
    },
    { middlewares, connectWebSocket() {}, async afterListen() {} },
    "/hmr",
    [],
    {
      setup(app) {
        application = app;
      },
    },
    csp,
  );
  const origin = application?.server?.url.origin;

  if (!origin) {
    await server.close();
    throw new Error("Dev server did not start");
  }

  return { origin, close: server.close };
}

const original = new TextEncoder().encode("opaque representation");

test("dev ignores conditional ranges whose validator was explicitly removed", async () => {
  for (const removed of ["ETag", "Last-Modified"]) {
    const server = await startBridge(
      (request, response) => {
        response.writeHead(request.headers.range ? 206 : 200);
        response.end("content");
      },
      undefined,
      { [removed]: { value: null, inherit: false } },
    );
    try {
      for (const condition of ['"version"', "Wed, 01 Jan 2020 00:00:00 GMT"]) {
        const response = await fetch(server.origin, {
          headers: { Range: "bytes=0-2", "If-Range": condition },
        });
        const deleted =
          (condition.startsWith('"') ? "ETag" : "Last-Modified") === removed;
        expect(response.status).toBe(deleted ? 200 : 206);
        await response.arrayBuffer();
      }
    } finally {
      await server.close();
    }
  }
});

test("no-store removes frontend cache validators only for GET and HEAD, preserving write preconditions", async () => {
  const server = await startBridge(
    (request, response) => {
      const condition = request.headers["if-none-match"];
      response.writeHead(condition ? 412 : 200, {
        "X-Received-Condition": condition ?? "absent",
      });
      response.end();
    },
    undefined,
    { "Cache-Control": { value: "no-store", inherit: false } },
  );
  try {
    for (const method of ["GET", "HEAD", "POST", "PUT"]) {
      const response = await fetch(server.origin, {
        method,
        headers: { "If-None-Match": "*" },
      });
      const write = method === "POST" || method === "PUT";
      expect(response.status).toBe(write ? 412 : 200);
      expect(response.headers.get("x-received-condition")).toBe(
        write ? "*" : "absent",
      );
      await response.arrayBuffer();
    }
  } finally {
    await server.close();
  }
});
const representations = [
  { encoding: "gzip", bytes: Bun.gzipSync(original) },
  { encoding: "zstd", bytes: Bun.zstdCompressSync(original) },
  { encoding: "custom", bytes: original },
];

for (const { encoding, bytes } of representations) {
  test(`dev bridge preserves ${encoding} representation bytes and metadata`, async () => {
    const server = await startBridge(
      (request, response) => {
        response.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-encoding": encoding,
          "content-length": String(bytes.length),
          etag: '"encoded-version"',
          "set-cookie": ["a=1; Path=/", "b=2; Path=/"],
        });
        response.end(request.method === "HEAD" ? undefined : bytes);
      },
      { name: "Content-Security-Policy", value: "default-src 'none'" },
    );

    try {
      for (const method of ["GET", "HEAD"]) {
        const response = await fetch(server.origin, {
          method,
          decompress: false,
        });

        expect(response.status).toBe(200);
        expect(response.headers.get("content-security-policy")).toBe(
          "default-src 'none'",
        );
        expect(response.headers.get("content-encoding")).toBe(encoding);
        expect(response.headers.get("content-length")).toBe(
          String(bytes.length),
        );
        expect(response.headers.get("etag")).toBe('"encoded-version"');
        expect(response.headers.getSetCookie()).toEqual([
          "a=1; Path=/",
          "b=2; Path=/",
        ]);
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(
          method === "HEAD" ? new Uint8Array() : new Uint8Array(bytes),
        );
      }
    } finally {
      await server.close();
    }
  });
}

test("dev bridge strips connection-specific headers and preserves redirects", async () => {
  const server = await startBridge((_request, response) => {
    response.writeHead(302, {
      location: "/destination",
      connection: "x-internal",
      "x-internal": "private",
    });
    response.end();
  });

  try {
    const response = await fetch(server.origin, { redirect: "manual" });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/destination");
    expect(response.headers.has("x-internal")).toBe(false);
    await response.body?.cancel();
  } finally {
    await server.close();
  }
});

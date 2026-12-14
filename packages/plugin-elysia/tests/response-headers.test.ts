import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createResponseHeaderPolicy } from "../src/response-headers";
import { createApplication } from "../src/application";
import { createAssetHandler } from "../src/static";
import { installRequestProxy } from "../src/proxy";

const context = {
  command: "dev" as const,
  mode: "development",
  options: {},
  logger: { info() {}, warn() {}, error() {} },
};

test.each([false, true])(
  "mounting an Elysia plugin preserves proxy, logging, headers and managed CSP=%j",
  async (managed) => {
    const csp = {
      name: "Content-Security-Policy" as const,
      value: "script-src 'self'",
    };
    const app = await createApplication(
      {
        setup(root) {
          installRequestProxy(root, async () => new Response("proxied"));
        },
      },
      context,
      managed ? csp : undefined,
      "",
      createResponseHeaderPolicy({
        "X-Policy": { value: "active", inherit: true },
        [csp.name]: { value: "img-src 'none'", inherit: true },
      }),
    );
    app.use(
      new Elysia().wrap((handle) => (request: Request) => handle(request)),
    );

    const response = await app.handle(new Request("http://localhost/"));
    expect(await response.text()).toBe("proxied");
    expect(response.headers.has("x-request-id")).toBe(true);
    expect(response.headers.get("x-policy")).toBe("active");
    expect(response.headers.get(csp.name)).toBe(
      managed ? "img-src 'none', script-src 'self'" : "img-src 'none'",
    );
  },
);

test("null removes outgoing request ID while access logs retain the internal ID", async () => {
  const ids: unknown[] = [];
  const app = await createApplication(
    { routes: (app) => app.get("/", () => "ok") },
    {
      ...context,
      logger: {
        ...context.logger,
        info(_message, fields) {
          ids.push(fields?.["http.request.id"]);
        },
      },
    },
    undefined,
    "",
    createResponseHeaderPolicy({
      "X-Request-ID": { value: null, inherit: true },
    }),
  );
  const response = await app.handle(
    new Request("http://localhost/", {
      headers: { "X-Request-ID": "trace-123" },
    }),
  );
  expect(response.headers.has("x-request-id")).toBe(false);
  expect(ids).toEqual(["trace-123"]);
});

test("removing managed CSP reports its dedicated configuration switch", async () => {
  await expect(
    createApplication(
      undefined,
      context,
      {
        name: "Content-Security-Policy",
        value: "default-src 'none'",
      },
      "",
      createResponseHeaderPolicy({
        "Content-Security-Policy": { value: null, inherit: true },
      }),
    ),
  ).rejects.toThrow("security.csp");
});

test("null deletes defaults, inherits per header and permits backend restoration", () => {
  const backend = {
    from: "/api",
    to: "http://localhost",
    headers: { "x-removed": "restored", "X-Upstream": null },
  };
  const policy = createResponseHeaderPolicy(
    {
      "X-Removed": { value: null, inherit: true },
      "X-Local": { value: null, inherit: false },
    },
    [backend],
  );
  const request = new Request("http://localhost/api");
  const response = () =>
    new Response("ok", {
      headers: {
        "X-Removed": "default",
        "X-Local": "local",
        "X-Upstream": "upstream",
      },
    });
  expect(policy.apply(request, response()).headers.has("X-Removed")).toBe(
    false,
  );
  policy.selectBackend(request, backend);
  const proxied = policy.apply(request, response());
  expect(proxied.headers.get("X-Removed")).toBe("restored");
  expect(proxied.headers.get("X-Local")).toBe("local");
  expect(proxied.headers.has("X-Upstream")).toBe(false);
});

test("deleted static validators cannot produce conditional 304 responses", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chef deleted validators "));
  await writeFile(join(directory, "index.html"), "content");
  try {
    const handle = await createAssetHandler(directory, {
      base: "",
      host: "127.0.0.1",
      port: 3000,
      mode: "production",
      origins: [],
      headers: {},
      silent: true,
      files: ["index.html"],
      responseHeaders: {
        ETag: { value: null, inherit: false },
        "Last-Modified": { value: null, inherit: false },
        "Cache-Control": { value: null, inherit: false },
        "X-Content-Type-Options": { value: null, inherit: false },
      },
    });
    for (const headers of [
      new Headers({ "If-None-Match": "*" }),
      new Headers({ "If-Modified-Since": "Fri, 01 Jan 2100 00:00:00 GMT" }),
    ]) {
      const response = await handle(
        new Request("http://localhost/", { headers }),
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("content");
      for (const name of [
        "etag",
        "last-modified",
        "cache-control",
        "x-content-type-options",
      ]) {
        expect(response.headers.has(name)).toBe(false);
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("header overrides preserve an unfinished stream, multiple cookies and response metadata", async () => {
  const policy = createResponseHeaderPolicy({
    "X-Common": { value: "common", inherit: true },
  });
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const headers = new Headers();
  headers.append("Set-Cookie", "first=1");
  headers.append("Set-Cookie", "second=2");
  const original = new Response(stream.readable, {
    status: 202,
    statusText: "Accepted stream",
    headers,
  });
  const response = policy.apply(
    new Request("http://localhost/stream"),
    original,
  );
  expect(response.bodyUsed).toBe(false);
  expect(response.status).toBe(202);
  expect(response.statusText).toBe("Accepted stream");
  expect(response.headers.get("x-common")).toBe("common");
  expect(response.headers.getSetCookie()).toEqual(["first=1", "second=2"]);
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Отсутствует поток ответа");
  }
  const writing = writer.write(new Uint8Array([0, 1, 255]));
  expect((await reader.read()).value).toEqual(new Uint8Array([0, 1, 255]));
  await writing;
  await writer.close();
  expect((await reader.read()).done).toBe(true);
});

test("backend-only headers and request selection cannot leak to other requests", () => {
  const backend = {
    from: "/api",
    to: "http://localhost",
    headers: { "X-Backend": "own" },
  };
  const policy = createResponseHeaderPolicy(undefined, [backend]);
  const proxied = new Request("http://localhost/api");
  const local = new Request("http://localhost/api/custom");
  policy.selectBackend(proxied, backend);
  expect(policy.enabled).toBe(true);
  expect(
    policy.apply(local, new Response("local")).headers.has("X-Backend"),
  ).toBe(false);
  expect(
    policy.apply(proxied, new Response("proxy")).headers.get("X-Backend"),
  ).toBe("own");
});

test("configured Vary retains the response's representation dimensions", () => {
  const policy = createResponseHeaderPolicy({
    Vary: { value: "Origin", inherit: true },
  });
  const response = policy.apply(
    new Request("http://localhost/"),
    new Response("compressed", { headers: { Vary: "Accept-Encoding" } }),
  );
  expect(response.headers.get("vary")).toBe("Accept-Encoding, Origin");
});

test("common headers decorate immutable redirects without changing location or status", () => {
  const policy = createResponseHeaderPolicy({
    "X-Common": { value: "common", inherit: false },
  });
  const response = policy.apply(
    new Request("http://localhost/"),
    Response.redirect("http://localhost/target", 307),
  );
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe("http://localhost/target");
  expect(response.headers.get("x-common")).toBe("common");
});

test("common no-store participates in static conditional response selection", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chef headers cache "));
  await writeFile(join(directory, "index.html"), "content");
  try {
    const handle = await createAssetHandler(directory, {
      base: "/",
      host: "127.0.0.1",
      port: 3000,
      mode: "production",
      origins: [],
      headers: {},
      silent: true,
      files: ["index.html"],
      responseHeaders: {
        "Cache-Control": { value: "no-store", inherit: false },
      },
    });
    const response = await handle(
      new Request("http://localhost/", { headers: { "If-None-Match": "*" } }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("content");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("common headers cover early errors and reject bypasses of the response boundary", async () => {
  const policy = createResponseHeaderPolicy({
    "X-Common": { value: "common", inherit: false },
  });
  const app = await createApplication(
    {
      setup(app) {
        return app.onRequest(() => new Response("early", { status: 401 }));
      },
    },
    context,
    undefined,
    "",
    policy,
  );
  const response = await app.handle(new Request("http://localhost/early"));
  expect(response.status).toBe(401);
  expect(response.headers.get("x-common")).toBe("common");
  for (const config of [
    { aot: false },
    { serve: { routes: { "/native": new Response("native") } } },
    { serve: { error: () => new Response("error") } },
  ]) {
    await expect(
      createApplication(
        { setup: () => new Elysia(config) },
        context,
        undefined,
        "",
        policy,
      ),
    ).rejects.toThrow("server.headers / backends.headers");
  }
});

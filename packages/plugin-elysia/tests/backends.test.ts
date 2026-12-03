import { test, expect } from "bun:test";
import { createBackendHandler, normalizeBackends } from "../src/backends";
import { createApplication } from "../src/application";

const logger = { info() {}, warn() {}, error() {} };

test("proxy forwards upload chunks before the request body finishes", async () => {
  const firstChunk = Promise.withResolvers<string>();
  const upload =
    Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();
  const encoder = new TextEncoder();
  const abort = new AbortController();
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const reader = request.body?.getReader();
      if (!reader) {
        return new Response(null, { status: 400 });
      }
      const first = await reader.read();
      let body = new TextDecoder().decode(first.value);
      firstChunk.resolve(body);
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) {
          break;
        }
        body += new TextDecoder().decode(chunk.value);
      }
      return new Response(body);
    },
  });
  try {
    const handle = createBackendHandler(
      [{ from: "/api", to: upstream.url.origin }],
      logger,
    );
    const response = handle(
      new Request("http://localhost/api/upload", {
        method: "POST",
        signal: abort.signal,
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            upload.resolve(controller);
            controller.enqueue(encoder.encode("first"));
          },
        }),
      }),
    );
    expect(
      await Promise.race([
        firstChunk.promise,
        Bun.sleep(2000).then(() => "buffered"),
      ]),
    ).toBe("first");
    const controller = await upload.promise;
    controller.enqueue(encoder.encode("last"));
    controller.close();
    expect(await (await response)?.text()).toBe("firstlast");
  } finally {
    abort.abort();
    await upstream.stop(true);
  }
});

test("API streams arrive before completion, survive 30 seconds and cancel with the client", async () => {
  const cancelled = Promise.withResolvers<void>();
  const stream =
    Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();
  const encoder = new TextEncoder();
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      server.timeout(request, 0);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            stream.resolve(controller);
            controller.enqueue(encoder.encode("data: first\n\n"));
          },
          cancel() {
            cancelled.resolve();
          },
        }),
        {
          headers: {
            "content-type": "text/event-stream",
            "cache-control": "no-cache",
          },
        },
      );
    },
  });
  const app = await createApplication(undefined, {
    command: "preview",
    mode: "production",
    logger,
    options: {},
  });
  const handle = createBackendHandler(
    [{ from: "/api", to: upstream.url.origin }],
    logger,
  );
  app.all(
    "*",
    async ({ request, server }) =>
      (await handle(request, server)) ?? new Response(null, { status: 404 }),
    { parse: "none" },
  );
  app.listen({ hostname: "127.0.0.1", port: 0 });
  const abort = new AbortController();
  try {
    const response = await fetch(
      `http://127.0.0.1:${app.server?.port}/api/events`,
      { signal: abort.signal },
    );
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error("Отсутствует поток API");
    }
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      "data: first\n\n",
    );
    const next = reader.read();
    // Keep an observer attached while the old timeout would reject this read.
    const observed = next.then(
      (chunk) => ({ chunk }),
      (error: unknown) => ({ error }),
    );
    await Bun.sleep(31_000);
    (await stream.promise).enqueue(encoder.encode("data: second\n\n"));
    const received = await observed;
    expect(received).not.toHaveProperty("error");
    if ("chunk" in received) {
      expect(new TextDecoder().decode(received.chunk.value)).toBe(
        "data: second\n\n",
      );
    }
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    abort.abort();
    await Promise.race([
      cancelled.promise,
      Bun.sleep(2000).then(() => {
        throw new Error("Upstream was not cancelled");
      }),
    ]);
  } finally {
    abort.abort();
    await app.stop(true);
    await upstream.stop(true);
  }
}, 40_000);

test("backends normalize prefixes, preserve target strings and reject invalid shapes", () => {
  expect(
    normalizeBackends([{ from: "/api/", to: "https://example.com/v1/" }]),
  ).toEqual([{ from: "/api", to: "https://example.com/v1/" }]);

  for (const to of [
    "relative",
    "",
    "file:///secret",
    "https://user:secret@example.com",
    "https://example.com/?secret=value",
    "https://example.com/#fragment",
  ]) {
    expect(normalizeBackends([{ from: "/api", to }])).toEqual([
      { from: "/api", to },
    ]);
  }

  for (const input of [
    null,
    {},
    [{ from: "api", to: "http://example.com" }],
    [{ from: "/api" }],
    [{ from: "/api", to: { value: "secret" } }],
    [
      { from: "/api", to: "http://example.com" },
      { from: "/api/", to: "http://other.com" },
    ],
  ]) {
    expect(() => normalizeBackends(input as never)).toThrow(/backends/);

    try {
      normalizeBackends(input as never);
    } catch (error) {
      expect(String(error)).not.toContain("secret");
    }
  }
});

test("HTTP proxy replaces the longest prefix, preserves query, method, raw body and response", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,

    async fetch(request) {
      const url = new URL(request.url);

      return Response.json(
        {
          path: url.pathname,
          query: url.search,
          method: request.method,
          body: await request.text(),
          authorization: request.headers.get("authorization"),
          cookie: request.headers.get("cookie"),
          host: request.headers.get("host"),
          hop: request.headers.get("x-hop"),
        },
        {
          status: 201,
          headers: {
            "set-cookie": "session=one; HttpOnly",
            "x-upstream": "yes",
            "x-accel-buffering": "yes",
          },
        },
      );
    },
  });

  try {
    const handle = createBackendHandler(
      [
        { from: "/api", to: upstream.url.origin },
        { from: "/api/special", to: `${upstream.url.origin}/v2/` },
      ],
      logger,
    );
    const response = await handle(
      new Request("http://chef.test/api/special/users?q=a%2Fb&q=2", {
        method: "POST",
        body: "raw=payload",
        headers: {
          authorization: "Bearer token",
          cookie: "input=one",
          connection: "x-hop",
          "x-hop": "remove",
          host: "chef.test",
        },
      }),
    );

    expect(response?.status).toBe(201);
    expect(response?.headers.get("x-accel-buffering")).toBe("no");
    expect(response?.headers.get("set-cookie")).toBe("session=one; HttpOnly");
    expect(await response?.json()).toEqual({
      path: "/v2//users",
      query: "?q=a%2Fb&q=2",
      method: "POST",
      body: "raw=payload",
      authorization: "Bearer token",
      cookie: "input=one",
      host: upstream.url.host,
      hop: null,
    });
    expect(
      await handle(new Request("http://chef.test/apiary")),
    ).toBeUndefined();

    for (const path of ["/api", "/api/"]) {
      expect(
        (await (await handle(new Request(`http://chef.test${path}`)))?.json())
          ?.path,
      ).toBe("/");
    }
  } finally {
    await upstream.stop(true);
  }
});

test("proxy preserves redirects, errors, cookies, binary data and compressed representations", async () => {
  const bytes = new Uint8Array([0, 255, 1, 128]);
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,

    fetch(request) {
      const path = new URL(request.url).pathname;

      if (path === "/redirect") {
        return new Response(null, {
          status: 302,
          headers: { location: "/login" },
        });
      }

      if (path === "/missing") {
        return new Response("API missing", { status: 404 });
      }

      if (path === "/empty") {
        return new Response(null, { status: 204 });
      }

      const headers = new Headers({
        "content-encoding": "gzip",
        "content-type": "application/octet-stream",
      });

      headers.append("set-cookie", "a=1; Path=/");
      headers.append("set-cookie", "b=2; Path=/");

      return new Response(Bun.gzipSync(bytes), { headers });
    },
  });

  try {
    const handle = createBackendHandler(
      [{ from: "/api", to: upstream.url.origin }],
      logger,
    );
    const redirect = await handle(new Request("http://chef.test/api/redirect"));

    expect(redirect?.status).toBe(302);
    expect(redirect?.headers.get("location")).toBe("/login");
    const missing = await handle(new Request("http://chef.test/api/missing"));

    expect(missing?.status).toBe(404);
    expect(await missing?.text()).toBe("API missing");
    expect(
      (await handle(new Request("http://chef.test/api/empty")))?.status,
    ).toBe(204);
    const response = await handle(new Request("http://chef.test/api/data"));

    expect(response?.headers.getSetCookie()).toEqual([
      "a=1; Path=/",
      "b=2; Path=/",
    ]);
    expect(response?.headers.get("content-encoding")).toBe("gzip");

    if (!response) {
      throw new Error("Прокси не обработал запрос");
    }

    expect(
      Bun.gunzipSync(new Uint8Array(await response.arrayBuffer())),
    ).toEqual(bytes);
  } finally {
    await upstream.stop(true);
  }
});

test("unavailable backend returns 502 without exposing target or credentials", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("ok"),
  });
  const target = upstream.url.origin;

  await upstream.stop(true);
  const errors: string[] = [];
  const handle = createBackendHandler([{ from: "/api", to: target }], {
    ...logger,
    error: (message: string) => {
      errors.push(message);
    },
  });
  const response = await handle(
    new Request("http://chef.test/api/private?token=secret"),
  );

  expect(response?.status).toBe(502);
  expect(await response?.text()).not.toContain("secret");
  expect(errors.join()).not.toContain(target);
  expect(errors.join()).not.toContain("secret");
});

test("exact prefix replacement preserves the difference between target path and trailing slash", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => new Response(new URL(request.url).pathname),
  });

  try {
    const handle = createBackendHandler(
      [{ from: "/api", to: `${upstream.url.origin}/v1` }],
      logger,
    );

    expect(
      await (await handle(new Request("http://chef.test/api")))?.text(),
    ).toBe("/v1");
    expect(
      await (await handle(new Request("http://chef.test/api/")))?.text(),
    ).toBe("/v1/");
  } finally {
    await upstream.stop(true);
  }
});

test("proxy retains unsupported content encoding and representation metadata", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      new Response("opaque bytes", {
        headers: {
          "content-encoding": "custom",
          "content-length": "12",
          etag: "encoded-version",
        },
      }),
  });

  try {
    const handle = createBackendHandler(
      [{ from: "/api", to: upstream.url.origin }],
      logger,
    );
    const response = await handle(new Request("http://chef.test/api"));

    expect(response?.headers.get("content-encoding")).toBe("custom");
    expect(response?.headers.get("content-length")).toBe("12");
    expect(response?.headers.get("etag")).toBe("encoded-version");
    expect(await response?.text()).toBe("opaque bytes");
  } finally {
    await upstream.stop(true);
  }
});

import { afterEach, expect, test } from "bun:test";
import { createChefLogger } from "../../core/src/index";
import { createFeatureProxy } from "../src/proxy";

const logger = createChefLogger({ stdout() {}, stderr() {} });
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) {
    await close();
  }
});

export const manifest = (name: string) => ({
  name,
  shared: [],
  metaData: {
    buildInfo: { buildVersion: "1" },
    globalName: "demo_remote",
    publicPath: "auto",
    remoteEntry: { name: "remoteEntry.js", path: "", type: "global" },
  },
});

function upstream(handle: (request: Request) => Response | Promise<Response>) {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handle });
  cleanups.push(() => server.stop(true));
  return server.url.origin;
}

function proxy(
  origin: string,
  feature: (request: Request) => Response | Promise<Response>,
  prefix = "/feature-42",
) {
  const instance = createFeatureProxy(prefix, logger);
  cleanups.push(instance.close);
  return (path: string, init?: RequestInit) =>
    instance.handle(
      new Request(`${origin}${path}`, init),
      async (request: Request) => feature(request),
    );
}

test("entry gateway probes public feature then default and pins every child independently", async () => {
  const requests: string[] = [];
  const origin = upstream(async (request) => {
    const url = new URL(request.url);
    requests.push(`${request.method} ${url.pathname}${url.search}`);
    if (url.pathname === "/feature-42/demo-b/mf-manifest.json") {
      return new Response("ingress 404", { status: 404 });
    }
    if (url.pathname.endsWith("/mf-manifest.json")) {
      return Response.json(manifest(url.pathname));
    }
    expect(request.headers.has("cookie")).toBe(false);
    return new Response(`${url.pathname}:${await request.text()}`);
  });
  const handle = proxy(origin, () => new Response("local", { status: 404 }));
  for (const name of ["a", "b", "c"]) {
    const mount = `/feature-42/demo-shell/__chef/feature-proxy/${Buffer.from(`/demo-${name}`).toString("base64url")}`;
    const response = await handle(`${mount}/mf-manifest.json?q=1`);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({
      name: `${name === "b" ? "" : "/feature-42"}/demo-${name}/mf-manifest.json`,
    });
    expect(
      await (
        await handle(`${mount}/api`, {
          method: "POST",
          body: name,
          headers: { cookie: "private=1" },
        })
      )?.text(),
    ).toBe(`${name === "b" ? "" : "/feature-42"}/demo-${name}/api:${name}`);
  }
  expect(requests).toEqual([
    "GET /feature-42/demo-a/mf-manifest.json?q=1",
    "POST /feature-42/demo-a/api",
    "GET /feature-42/demo-b/mf-manifest.json?q=1",
    "GET /demo-b/mf-manifest.json?q=1",
    "POST /demo-b/api",
    "GET /feature-42/demo-c/mf-manifest.json?q=1",
    "POST /feature-42/demo-c/api",
  ]);
});

test("entry gateway rejects path escapes and serves no unselected resources", async () => {
  let requests = 0;
  const origin = upstream(() => {
    requests++;
    return Response.json(manifest("unexpected"));
  });
  const handle = proxy(origin, () => new Response("local", { status: 404 }));
  const base = "/__chef/feature-proxy/";
  for (const mount of [
    "//evil.example/app",
    "/app/../secret",
    "/app/%2fsecret",
    "/__chef/internal",
    "https://evil.example/app",
  ]) {
    expect(
      (
        await handle(
          `${base}${Buffer.from(mount).toString("base64url")}/mf-manifest.json`,
        )
      )?.status,
    ).toBe(400);
  }
  expect(
    (await handle(`${base}L2RlbW8tYQ/api`, { method: "POST", body: "write" }))
      ?.status,
  ).toBe(404);
  expect(requests).toBe(0);
});

for (const status of [401, 403, 429, 500, 302, 200]) {
  test(`entry gateway does not fall back for feature status ${status}`, async () => {
    const requests: string[] = [];
    const origin = upstream((request) => {
      requests.push(new URL(request.url).pathname);
      return new Response("not a manifest", { status });
    });
    const handle = proxy(origin, () => new Response(null, { status: 404 }));
    const response = await handle(
      "/demo-shell/__chef/feature-proxy/L2RlbW8tYQ/mf-manifest.json",
    );
    expect(response?.status).toBe(status >= 400 ? status : 502);
    expect(requests).toEqual(["/feature-42/demo-a/mf-manifest.json"]);
  });
}

test("entry gateway rejects proxy loops and probes a cold HEAD with GET", async () => {
  const methods: string[] = [];
  const origin = upstream((request) => {
    methods.push(request.method);
    return Response.json(manifest("feature"));
  });
  const handle = proxy(origin, () => new Response("local"));
  const path = "/__chef/feature-proxy/L2RlbW8tYQ/mf-manifest.json";
  expect(
    (await handle(path, { headers: { "x-chef-feature-gateway": "1" } }))
      ?.status,
  ).toBe(508);
  const head = await handle(path, { method: "HEAD" });
  expect(head?.status).toBe(200);
  expect(await head?.text()).toBe("");
  expect((await handle(path))?.status).toBe(200);
  expect(methods).toEqual(["GET"]);
  expect(
    await (
      await handle("/demo-a/mf-manifest.json", {
        headers: { "x-chef-feature-gateway": "1" },
      })
    )?.text(),
  ).toBe("local");
});

test("no options: feature uses the existing handler; local paths and assets stay local", async () => {
  let defaults = 0;
  const origin = upstream(() => {
    defaults++;
    return new Response("unexpected");
  });
  const handle = proxy(origin, (request) =>
    request.url.endsWith("mf-manifest.json")
      ? Response.json(manifest("feature"))
      : new Response("local", { status: 404 }),
  );
  expect(
    await (await handle("/feature-42/any-app/mf-manifest.json"))?.json(),
  ).toEqual(manifest("feature"));
  expect((await handle("/feature-42/any-app/missing.js"))?.status).toBe(404);
  expect(await (await handle("/static/main.js"))?.text()).toBe("local");
  expect(defaults).toBe(0);
});

for (const stripped of [false, true]) {
  test(`404 manifest selects same-origin path without deployment prefix (stripped=${stripped})`, async () => {
    const requests: string[] = [];
    const origin = upstream(async (request) => {
      const url = new URL(request.url);
      requests.push(`${request.method} ${url.pathname}${url.search}`);
      if (url.pathname === "/anything/mf-manifest.json") {
        return Response.json(manifest("default"));
      }
      return new Response(await request.text(), { status: 404 });
    });
    const handle = proxy(origin, () => new Response(null, { status: 404 }));
    const mount = `${stripped ? "" : "/feature-42"}/anything`;
    expect(
      await (await handle(`${mount}/mf-manifest.json?q=1`))?.json(),
    ).toEqual(manifest("default"));
    expect((await handle(`${mount}/chunk.js`))?.status).toBe(404);
    expect(
      await (
        await handle(`${mount}/api?q=2`, { method: "POST", body: "write-once" })
      )?.text(),
    ).toBe("write-once");
    expect(requests).toEqual([
      "GET /anything/mf-manifest.json?q=1",
      "GET /anything/chunk.js",
      "POST /anything/api?q=2",
    ]);
  });
}

test("nested MFE select independently and pin default after feature appears", async () => {
  let appears = false;
  let featureChecks = 0;
  const origin = upstream((request) =>
    request.url.includes("mf-manifest.json")
      ? Response.json(manifest("default-b"))
      : new Response("default-b"),
  );
  const handle = proxy(origin, (request) => {
    if (new URL(request.url).pathname.endsWith("mf-manifest.json")) {
      featureChecks++;
      if (request.url.includes("/b/") && !appears) {
        return new Response(null, { status: 404 });
      }
      return Response.json(manifest("feature"));
    }
    return new Response("feature");
  });
  for (const name of ["a", "b", "c"]) {
    expect((await handle(`/feature-42/${name}/mf-manifest.json`))?.status).toBe(
      200,
    );
  }
  appears = true;
  expect(await (await handle("/feature-42/b/chunk.js"))?.text()).toBe(
    "default-b",
  );
  expect(await (await handle("/feature-42/c/chunk.js"))?.text()).toBe(
    "feature",
  );
  expect(
    (await handle("/feature-42/b/mf-manifest.json"))?.headers.get(
      "cache-control",
    ),
  ).toBe("no-store");
  expect(featureChecks).toBe(3);
});

for (const prefix of ["", "/"]) {
  test(`empty deployment ${JSON.stringify(prefix)} leaves requests untouched`, async () => {
    const handle = proxy(
      "http://unused.test",
      () => new Response("original", { status: 404 }),
      prefix,
    );
    expect(await (await handle("/anything/mf-manifest.json"))?.text()).toBe(
      "original",
    );
  });
}

for (const status of [401, 403, 429, 500, 502]) {
  test(`feature ${status} never falls back`, async () => {
    let defaults = 0;
    const origin = upstream(() => {
      defaults++;
      return Response.json(manifest("default"));
    });
    expect(
      (
        await proxy(
          origin,
          () => new Response(null, { status }),
        )("/a/mf-manifest.json")
      )?.status,
    ).toBe(status);
    expect(defaults).toBe(0);
  });
}

test("invalid JSON, incomplete manifests and redirects are not pinned", async () => {
  let attempts = 0;
  const handle = proxy("http://unused.test", () => {
    attempts++;
    if (attempts === 1) {
      return new Response("<html>bad</html>");
    }
    if (attempts === 2) {
      return Response.json({ metaData: { remoteEntry: { name: "entry.js" } } });
    }
    if (attempts === 3) {
      return new Response(null, {
        status: 302,
        headers: { location: "/login" },
      });
    }
    return Response.json(manifest("recovered"));
  });
  for (let i = 0; i < 3; i++) {
    expect((await handle("/a/mf-manifest.json"))?.status).toBe(502);
  }
  expect((await handle("/a/mf-manifest.json"))?.status).toBe(200);
});

test("default origin comes from ingress headers and is isolated between hosts", async () => {
  const one = upstream(() => Response.json(manifest("one")));
  const two = upstream(() => Response.json(manifest("two")));
  const handle = proxy(
    "http://internal.test",
    () => new Response(null, { status: 404 }),
  );
  for (const [origin, name] of [
    [one, "one"],
    [two, "two"],
  ]) {
    const response = await handle("/a/mf-manifest.json", {
      headers: {
        "x-forwarded-host": new URL(origin).host,
        "x-forwarded-proto": "http",
      },
    });
    expect(await response?.json()).toEqual(manifest(name));
  }
});

test("only a leading complete deployment prefix is removed", async () => {
  const paths: string[] = [];
  const origin = upstream((request) => {
    paths.push(new URL(request.url).pathname);
    return Response.json(manifest("default"));
  });
  const handle = proxy(origin, () => new Response(null, { status: 404 }));
  await handle("/feature-420/a/mf-manifest.json");
  await handle("/other/feature-42/a/mf-manifest.json");
  expect(paths).toEqual([
    "/feature-420/a/mf-manifest.json",
    "/other/feature-42/a/mf-manifest.json",
  ]);
});

test("unknown assets/API pass through; known fallback rejects traversal and loops", async () => {
  const origin = upstream((request) =>
    request.url.endsWith("mf-manifest.json")
      ? Response.json(manifest("default"))
      : new Response(request.headers.get("x-chef-feature-proxy")),
  );
  const handle = proxy(origin, () => new Response("local", { status: 404 }));
  expect(
    await (
      await handle("/api/write", { method: "POST", body: "body" })
    )?.text(),
  ).toBe("local");
  await handle("/feature-42/a/mf-manifest.json");
  expect((await handle("/feature-42/a/%2f..%2fsecret"))?.status).toBe(400);
  expect(
    (
      await handle("/feature-42/a/chunk.js", {
        headers: { "x-chef-feature-proxy": "1" },
      })
    )?.status,
  ).toBe(508);
  expect(
    await (
      await handle("/feature-42/a/chunk.js", {
        headers: { connection: "x-chef-feature-proxy" },
      })
    )?.text(),
  ).toBe("1");
});

test("fallback does not forward credentials", async () => {
  const origin = upstream((request) => {
    expect(request.headers.get("authorization")).toBeNull();
    expect(request.headers.get("cookie")).toBeNull();
    return request.url.endsWith("mf-manifest.json")
      ? Response.json(manifest("default"))
      : new Response("ok", { headers: { "set-cookie": "session=test" } });
  });
  const handle = proxy(origin, () => new Response(null, { status: 404 }));
  await handle("/feature-42/a/mf-manifest.json");
  const response = await handle("/feature-42/a/api", {
    headers: { cookie: "session=one", authorization: "Bearer example" },
  });
  expect(response?.headers.has("set-cookie")).toBe(false);
});

test("concurrent manifest requests share one check; pending checks are bounded", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  cleanups.push(release);
  let checks = 0;
  const handle = proxy("http://unused.test", async () => {
    checks++;
    await gate;
    return Response.json(manifest("feature"));
  });
  const pending = Array.from({ length: 16 }, (_, i) =>
    handle(`/app-${i}/mf-manifest.json`),
  );
  const repeated = handle("/app-0/mf-manifest.json");
  expect((await handle("/overflow/mf-manifest.json"))?.status).toBe(503);
  release();
  expect((await repeated)?.status).toBe(200);
  await Promise.all(pending);
  expect(checks).toBe(16);
});

test("compressed feature manifests are validated and decoded before pinning", async () => {
  const handle = proxy(
    "http://unused.test",
    () =>
      new Response(Bun.gzipSync(JSON.stringify(manifest("compressed"))), {
        headers: { "content-encoding": "gzip" },
      }),
  );
  const response = await handle("/a/mf-manifest.json");
  expect(await response?.json()).toEqual(manifest("compressed"));
  expect(response?.headers.has("content-encoding")).toBe(false);
});

test("local root manifest never captures the whole deployment", async () => {
  let defaults = 0;
  const origin = upstream(() => {
    defaults++;
    return Response.json(manifest("default"));
  });
  const handle = proxy(origin, () => new Response("local", { status: 404 }));
  expect((await handle("/feature-42/mf-manifest.json"))?.status).toBe(404);
  expect(
    await (
      await handle("/feature-42/api", { method: "POST", body: "write" })
    )?.text(),
  ).toBe("local");
  expect(defaults).toBe(0);
});

test("cold manifest selection requests a complete response despite browser validators", async () => {
  const handle = proxy("http://unused.test", (request) =>
    request.headers.has("if-none-match") || request.headers.has("range")
      ? new Response(null, { status: 304 })
      : Response.json(manifest("complete")),
  );
  expect(
    (
      await handle("/a/mf-manifest.json", {
        headers: { "if-none-match": "old", range: "bytes=0-8" },
      })
    )?.status,
  ).toBe(200);
});

for (const streaming of [false, true]) {
  test(`shutdown releases a stuck local manifest (stream=${streaming})`, async () => {
    const instance = createFeatureProxy("/feature-42", logger);
    let cancelled = false;
    const pending = instance.handle(
      new Request("http://unused.test/app/mf-manifest.json"),
      async () =>
        streaming
          ? new Response(
              new ReadableStream({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode("{"));
                },
                cancel() {
                  cancelled = true;
                },
              }),
            )
          : new Promise<Response>(() => {}),
    );
    await Bun.sleep(10);
    instance.close();
    const status = await Promise.race([
      pending.then((response) => response?.status),
      Bun.sleep(100).then(() => "hanging"),
    ]);
    expect(status).toBe(503);
    if (streaming) {
      expect(cancelled).toBe(true);
    }
  });
}

test("manifest size and total snapshot budget remain bounded", async () => {
  const oversized = proxy(
    "http://unused.test",
    () => new Response(" ".repeat(2 * 1024 * 1024 + 1)),
  );
  expect((await oversized("/large/mf-manifest.json"))?.status).toBe(502);
  const handle = proxy("http://unused.test", () =>
    Response.json({ ...manifest("large"), padding: " ".repeat(1024 * 1024) }),
  );
  for (let index = 0; index < 15; index++) {
    const response = await handle(`/app-${index}/mf-manifest.json`);
    expect(response?.status).toBe(200);
    await response?.body?.cancel();
  }
  expect((await handle("/overflow/mf-manifest.json"))?.status).toBe(503);
  const pinned = await handle("/app-0/mf-manifest.json");
  expect(pinned?.status).toBe(200);
  await pinned?.body?.cancel();
});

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

for (const feature of [true, false]) {
  test(`authenticated manifests and API preserve caller cookies and Set-Cookie (feature=${feature})`, async () => {
    const calls: string[] = [];
    const origin = upstream((request) => {
      const path = new URL(request.url).pathname;
      const user = request.headers.get("authorization");
      calls.push(`${path}:${user}`);
      expect(request.headers.get("cookie")).toBe(`session=${user}`);
      if (!feature && path.startsWith("/feature-42/")) {
        return new Response(null, { status: 404 });
      }
      const headers = new Headers();
      headers.append(
        "set-cookie",
        `rotated=${user}; Path=/; HttpOnly; SameSite=Lax`,
      );
      headers.append(
        "set-cookie",
        `scoped=${user}; Path=${feature ? "/feature-42" : ""}/demo-a; HttpOnly; Secure; SameSite=None; Priority=High`,
      );
      return path.endsWith("mf-manifest.json")
        ? Response.json(manifest(user ?? "anonymous"), { headers })
        : new Response(user, { headers });
    });
    const handle = proxy(origin, () => new Response(null, { status: 404 }));
    const mount = "/feature-42/demo-shell/__chef/feature-proxy/L2RlbW8tYQ";
    for (const user of ["Alice", "Bob", "Alice"]) {
      const headers = { authorization: user, cookie: `session=${user}` };
      const response = await handle(`${mount}/mf-manifest.json`, { headers });
      expect(response?.status).toBe(200);
      const payload = await response?.json();
      expect(payload).toMatchObject({ name: user });
      expect(response?.headers.getSetCookie()).toEqual([
        `rotated=${user}; Path=/; HttpOnly; SameSite=Lax`,
        `scoped=${user}; Path=${mount}; HttpOnly; Secure; SameSite=None; Priority=High`,
      ]);
      const api = await handle(
        new URL("api", payload.metaData.publicPath).pathname,
        { headers },
      );
      expect(await api?.text()).toBe(user);
      expect(api?.headers.getSetCookie()).toHaveLength(2);
    }
    expect(
      calls.filter((call) =>
        call.startsWith("/feature-42/demo-a/mf-manifest.json"),
      ),
    ).toHaveLength(3);
  });
}

test("an unauthenticated probe neither caches a challenge nor leaks its cookies to another caller", async () => {
  const origin = upstream(async (request) => {
    const user = request.headers.get("authorization");
    if (!user) {
      await Bun.sleep(20);
      return new Response("login", {
        status: 401,
        headers: {
          "www-authenticate": "Bearer",
          "set-cookie": "challenge=guest; Path=/",
        },
      });
    }
    return Response.json(manifest(user), {
      headers: { "set-cookie": `session=${user}; Path=/` },
    });
  });
  const handle = proxy(origin, () => new Response(null, { status: 404 }));
  const path = "/__chef/feature-proxy/L2RlbW8tYQ/mf-manifest.json";
  const [guest, user] = await Promise.all([
    handle(path),
    handle(path, { headers: { authorization: "Alice" } }),
  ]);
  expect(guest?.status).toBe(401);
  expect(guest?.headers.get("www-authenticate")).toBe("Bearer");
  expect(guest?.headers.getSetCookie()).toContain("challenge=guest; Path=/");
  expect(await user?.json()).toMatchObject({ name: "Alice" });
  expect(user?.headers.getSetCookie()).toEqual(["session=Alice; Path=/"]);
});

test("an initial auth redirect can log in through another replica before a source is pinned", async () => {
  const paths: string[] = [];
  let nonce = 0;
  const origin = upstream((request) => {
    const path = new URL(request.url).pathname;
    paths.push(`${request.method} ${path}`);
    if (path === "/feature-42/demo-a/mf-manifest.json") {
      return new Response(null, { status: 404 });
    }
    if (path === "/demo-a/mf-manifest.json") {
      return request.headers.get("cookie")?.includes("session=one")
        ? Response.json(manifest("private"))
        : new Response(null, {
            status: 302,
            headers: {
              location: "/demo-a/login",
              "set-cookie": `nonce=${++nonce}; Path=/demo-a; HttpOnly`,
            },
          });
    }
    if (path === "/demo-a/login") {
      if (!request.headers.get("cookie")?.includes(`nonce=${nonce}`)) {
        return new Response("invalid nonce", { status: 401 });
      }
      return new Response("logged in", {
        headers: { "set-cookie": "session=one; Path=/demo-a; HttpOnly" },
      });
    }
    return new Response(null, { status: 404 });
  });
  const handle = proxy(origin, () => new Response(null, { status: 404 }));
  const mount = "/feature-42/demo-shell/__chef/feature-proxy/L2RlbW8tYQ";
  const redirect = await handle(`${mount}/mf-manifest.json`);
  expect(redirect?.status).toBe(302);
  expect(redirect?.headers.get("location")).toBe(
    `${origin}${mount}/__chef_source/default/login`,
  );
  const cookies = redirect?.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";", 1)[0])
    .join("; ");
  const secondReplica = proxy(
    origin,
    () => new Response(null, { status: 404 }),
  );
  const login = await secondReplica(
    new URL(redirect?.headers.get("location") ?? "").pathname,
    {
      method: "POST",
      body: "credentials",
      headers: { cookie: cookies ?? "" },
    },
  );
  expect(await login?.text()).toBe("logged in");
  expect(login?.headers.getSetCookie()).toEqual([
    `session=one; Path=${mount}; HttpOnly`,
  ]);
  expect(paths.filter((path) => path.startsWith("POST"))).toEqual([
    "POST /demo-a/login",
  ]);
  expect(nonce).toBe(1);
  const authenticated = await handle(`${mount}/mf-manifest.json`, {
    headers: { cookie: "session=one" },
  });
  expect(authenticated?.status).toBe(200);
});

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
    expect(request.headers.get("cookie")).toBe("private=1");
    return new Response(`${url.pathname}:${await request.text()}`);
  });
  const handle = proxy(origin, () => new Response("local", { status: 404 }));
  for (const name of ["a", "b", "c"]) {
    const mount = `/feature-42/demo-shell/__chef/feature-proxy/${Buffer.from(`/demo-${name}`).toString("base64url")}`;
    const response = await handle(`${mount}/mf-manifest.json?q=1`);
    expect(response?.status).toBe(200);
    const payload = await response?.json();
    expect(payload).toMatchObject({
      name: `${name === "b" ? "" : "/feature-42"}/demo-${name}/mf-manifest.json`,
    });
    expect(
      await (
        await handle(new URL("api", payload.metaData.publicPath).pathname, {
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

test("entry gateway rejects path escapes and probes manifest before an unselected API", async () => {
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
  ).toBe(200);
  expect(requests).toBe(2);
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
    expect(response?.status).toBe(status === 200 ? 502 : status);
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
  expect(methods).toEqual(["GET", "GET"]);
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
    expect((await handle("/a/mf-manifest.json"))?.status).toBe(
      i === 2 ? 302 : 502,
    );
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

test("fallback forwards credentials and Set-Cookie", async () => {
  const origin = upstream((request) => {
    expect(request.headers.get("authorization")).toBe("Bearer example");
    expect(request.headers.get("cookie")).toBe("session=one");
    return request.url.endsWith("mf-manifest.json")
      ? Response.json(manifest("default"))
      : new Response("ok", { headers: { "set-cookie": "session=test" } });
  });
  const handle = proxy(origin, () => new Response(null, { status: 404 }));
  await handle("/feature-42/a/mf-manifest.json", {
    headers: { cookie: "session=one", authorization: "Bearer example" },
  });
  const response = await handle("/feature-42/a/api", {
    headers: { cookie: "session=one", authorization: "Bearer example" },
  });
  expect(response?.headers.getSetCookie()).toEqual(["session=test"]);
});

test("concurrent manifest responses remain private; active manifests are bounded", async () => {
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
  const pending = Array.from({ length: 15 }, (_, i) =>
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

test("manifest size and source registry remain bounded without caching response bodies", async () => {
  const oversized = proxy(
    "http://unused.test",
    () => new Response(" ".repeat(2 * 1024 * 1024 + 1)),
  );
  expect((await oversized("/large/mf-manifest.json"))?.status).toBe(502);
  const handle = proxy("http://unused.test", () =>
    Response.json(manifest("bounded")),
  );
  for (let index = 0; index < 1024; index++) {
    const response = await handle(`/app-${index}/mf-manifest.json`);
    expect(response?.status).toBe(200);
    await response?.body?.cancel();
  }
  expect((await handle("/overflow/mf-manifest.json"))?.status).toBe(503);
  const pinned = await handle("/app-0/mf-manifest.json");
  expect(pinned?.status).toBe(200);
  await pinned?.body?.cancel();
});

test("new gateway manifests reselect feature while previous resource URLs keep their source across replicas", async () => {
  let featureAvailable = false;
  const calls: string[] = [];
  const origin = upstream((request) => {
    const path = new URL(request.url).pathname;
    calls.push(path);
    const feature = path.startsWith("/feature-42/");
    if (feature && !featureAvailable) {
      return new Response(null, { status: 404 });
    }
    return path.endsWith("/mf-manifest.json")
      ? Response.json(manifest(feature ? "feature" : "default"))
      : new Response(feature ? "feature" : "default");
  });
  const handle = proxy(origin, () => new Response(null, { status: 404 }));
  const replica = proxy(origin, () => new Response(null, { status: 404 }));
  const mount = "/feature-42/demo-shell/__chef/feature-proxy/L2RlbW8tYQ";
  const load = async () => {
    const response = await handle(`${mount}/mf-manifest.json`);
    expect(response?.status).toBe(200);
    return response?.json();
  };
  const initial = await load();
  expect(initial.name).toBe("default");
  expect(initial.metaData.publicPath).toBe(
    `${origin}${mount}/__chef_source/default/`,
  );
  featureAvailable = true;
  const fresh = await load();
  expect(fresh.name).toBe("feature");
  expect(fresh.metaData.publicPath).toBe(
    `${origin}${mount}/__chef_source/feature/`,
  );
  for (const resource of ["static/js/async/lazy.js", "api"]) {
    expect(
      await (
        await replica(new URL(resource, initial.metaData.publicPath).pathname)
      )?.text(),
    ).toBe("default");
    expect(
      await (
        await replica(new URL(resource, fresh.metaData.publicPath).pathname)
      )?.text(),
    ).toBe("feature");
  }
  featureAvailable = false;
  expect((await load()).name).toBe("default");
  const before = calls.length;
  expect(
    (await handle(`${mount}/__chef_source/feature/static/js/async/missing.js`))
      ?.status,
  ).toBe(404);
  expect(calls.slice(before)).toEqual([
    "/feature-42/demo-a/static/js/async/missing.js",
  ]);
});

test("gateway source selectors reject malformed values before any upstream request", async () => {
  let calls = 0;
  const origin = upstream(() => {
    calls++;
    return Response.json(manifest("unexpected"));
  });
  const handle = proxy(origin, () => new Response(null, { status: 404 }));
  for (const path of [
    "__chef_source",
    "__chef_source/feature",
    "__chef_source/unknown/api",
    "__chef_source/https:/evil.example/api",
    "__chef_source/%66eature/api",
  ]) {
    expect(
      (await handle(`/__chef/feature-proxy/L2RlbW8tYQ/${path}`))?.status,
    ).toBe(400);
  }
  expect(calls).toBe(0);
});

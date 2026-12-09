import { expect, test } from "bun:test";
import { createDevelopmentRemoteProxy } from "../src/dev-remotes";

const logger = { info() {}, warn() {}, error() {} };

test("discovery preserves an explicit ancestor's upstream and credentials while observing its child manifests", async () => {
  const unexpected: string[] = [];
  const parent = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname !== "/parent/mf-manifest.json") {
        unexpected.push(pathname);
      }
      return Response.json({
        remotes: [
          {
            federationContainerName: "demo_b",
            entry: "/explicit/child/mf-manifest.json",
          },
        ],
      });
    },
  });
  const explicit = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/remote/child/mf-manifest.json") {
        return Response.json({
          remotes: [
            {
              federationContainerName: "demo_c",
              entry: "/demo-c/mf-manifest.json",
            },
          ],
        });
      }
      return Response.json({
        path: pathname,
        cookie: request.headers.get("cookie"),
      });
    },
  });
  const proxy = createDevelopmentRemoteProxy(
    [
      {
        name: "@demo/a",
        upstream: `${parent.url.origin}/parent/mf-manifest.json`,
        prefix: "/a/assets/",
        server: {
          prefix: "/a/server/",
          publicPath: "/parent",
          credentials: true,
        },
      },
      {
        name: "@demo/explicit",
        upstream: `${explicit.url.origin}/remote/mf-manifest.json`,
        prefix: "/explicit/assets/",
        server: {
          prefix: "/explicit/server/",
          publicPath: "/explicit",
          credentials: false,
        },
      },
    ],
    logger,
    async () => undefined,
    "@demo/host",
    "/host",
  );
  const request = (path: string) =>
    new Request(`http://local.test${path}`, {
      headers: { cookie: "session=host" },
    });
  try {
    const responses = await Promise.all([
      proxy.resources(request("/a/assets/mf-manifest.json")),
      proxy.resources(request("/a/assets/mf-manifest.json")),
    ]);
    expect(responses.map((response) => response?.status)).toEqual([200, 200]);
    expect(
      await (await proxy.publicPaths(request("/explicit/child/api")))?.json(),
    ).toEqual({
      path: "/remote/child/api",
      cookie: null,
    });
    expect(
      (await proxy.publicPaths(request("/explicit/child/mf-manifest.json")))
        ?.status,
    ).toBe(200);
    expect(
      await (await proxy.publicPaths(request("/demo-c/api")))?.json(),
    ).toEqual({ path: "/demo-c/api", cookie: null });
    expect(unexpected).toEqual([]);
  } finally {
    parent.stop(true);
    explicit.stop(true);
  }
});

import { expect, test } from "bun:test";
import { fixture, ready, start, stop } from "./support";
import { WebSocketClient } from "../../packages/plugin-elysia/src/websocket-client";

test("declared dev remotes proxy public API paths with credentials and respect explicit routes", async () => {
  const requests: string[] = [];
  const upstream = Bun.serve<{ cookie: string | null; path: string }>({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, server) {
      const url = new URL(request.url);
      if (request.headers.get("upgrade") === "websocket") {
        if (
          server.upgrade(request, {
            data: { cookie: request.headers.get("cookie"), path: url.pathname },
          })
        ) {
          return;
        }
        return new Response("upgrade failed", { status: 400 });
      }
      requests.push(url.pathname);
      return Response.json(
        {
          path: url.pathname,
          query: url.search,
          method: request.method,
          body: await request.text(),
          cookie: request.headers.get("cookie"),
          authorization: request.headers.get("authorization"),
        },
        { headers: { "set-cookie": "session=remote; Path=/" } },
      );
    },
    websocket: {
      message(socket, message) {
        socket.send(JSON.stringify({ ...socket.data, message }));
      },
    },
  });
  const project = await fixture(
    `export default {app:{scope:'demo',name:'host'},basePath:'/host',dev: { host:'127.0.0.1',port:32540 }, server:{host:'127.0.0.1',port:32540},federation:{devOrigin:${JSON.stringify(upstream.url.origin)},remotes:['@demo/layout',{name:'@demo/isolated',entry:'/isolated/mf-manifest.json',serverProxy:{credentials:false}}]},backends:[{from:'/demo-layout/override',to:${JSON.stringify(`${upstream.url.origin}/explicit`)}}]};`,
    undefined,
    `export default { routes(app){return app.get('/own',()=> 'local');}};`,
  );
  let running: ReturnType<typeof start> | undefined;
  try {
    running = start(project.root, ["dev"], { CHEF_TYPES_DISABLED: "true" });
    await ready(32540, running, "/host/own");
    for (const prefix of [
      "/demo-layout",
      "/host/__chef/apps/demo-layout/server",
    ]) {
      const response = await fetch(
        `http://127.0.0.1:32540${prefix}/api/helper/api/v1/events?q=1`,
        {
          method: "POST",
          body: "event",
          headers: { cookie: "session=local", authorization: "Bearer local" },
        },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        path: "/demo-layout/api/helper/api/v1/events",
        query: "?q=1",
        method: "POST",
        body: "event",
        cookie: "session=local",
        authorization: "Bearer local",
      });
      expect(response.headers.get("set-cookie")).toBe("session=remote; Path=/");
    }
    const overridden = await fetch(
      "http://127.0.0.1:32540/demo-layout/override/events",
    );
    expect((await overridden.json()).path).toBe("/explicit/events");
    const isolated = await fetch("http://127.0.0.1:32540/isolated/api", {
      headers: { cookie: "session=local", authorization: "Bearer local" },
    });
    expect(await isolated.json()).toMatchObject({
      cookie: null,
      authorization: null,
    });
    expect(isolated.headers.get("set-cookie")).toBeNull();
    for (const [prefix, cookie] of [
      ["/demo-layout", "session=local"],
      ["/isolated", null],
    ] as const) {
      const socket = new WebSocketClient(
        `ws://127.0.0.1:32540${prefix}/events`,
        { headers: { cookie: "session=local" } },
      );
      try {
        const reply = await new Promise<string>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error("WebSocket timeout")),
            3000,
          );
          socket.onopen = () => socket.send("event");
          socket.onerror = () => {
            clearTimeout(timeout);
            reject(new Error("WebSocket error"));
          };
          socket.onmessage = (event) => {
            clearTimeout(timeout);
            resolve(String(event.data));
          };
        });
        expect(JSON.parse(reply)).toEqual({
          cookie,
          path: `${prefix}/events`,
          message: "event",
        });
      } finally {
        socket.close();
      }
    }
    const before = requests.length;
    expect(
      (await fetch("http://127.0.0.1:32540/demo-layout-other/api")).status,
    ).toBe(404);
    expect(requests.length).toBe(before);
    expect(
      (await fetch("http://127.0.0.1:32540/demo-layout/%2f..%2fprivate"))
        .status,
    ).toBe(400);
  } finally {
    if (running) {
      await stop(running);
    }
    await project.close();
    upstream.stop(true);
  }
}, 30000);

test("local handlers override remote public paths with URL characters", async () => {
  const requests: string[] = [];
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(path);
      return new Response(path);
    },
  });
  const project = await fixture(
    `export default {app:{scope:'demo',name:'host'},dev: { host:'127.0.0.1',port:32542 }, server:{host:'127.0.0.1',port:32542},federation:{remotes:[{name:'@demo/layout',entry:${JSON.stringify(`${upstream.url.origin}/demo+layout/mf-manifest.json`)}}]}};`,
    undefined,
    `export default { routes(app){return app.get('/demo+layout/api/local',()=> 'local');}};`,
  );
  const running = start(project.root, ["dev"], { CHEF_TYPES_DISABLED: "true" });
  try {
    await ready(32542, running, "/demo+layout/api/local");
    expect(
      await (
        await fetch("http://127.0.0.1:32542/demo+layout/api/local")
      ).text(),
    ).toBe("local");
    expect(requests).toEqual([]);
    expect(
      await (
        await fetch("http://127.0.0.1:32542/demo+layout/api/events")
      ).text(),
    ).toBe("/demo+layout/api/events");
    expect(requests).toEqual(["/demo+layout/api/events"]);
  } finally {
    await stop(running);
    await project.close();
    upstream.stop(true);
  }
}, 30000);

test("dev rejects a remote public mount that overlaps the local application base", async () => {
  const project = await fixture(
    `export default {app:{scope:'demo',name:'host'},basePath:'/demo-layout',dev: { host:'127.0.0.1',port:32541 }, server:{host:'127.0.0.1',port:32541},federation:{devOrigin:'https://apps.invalid',remotes:['@demo/layout']}};`,
  );
  const running = start(project.root, ["dev"], { CHEF_TYPES_DISABLED: "true" });
  try {
    let startupError: string | undefined;
    try {
      await ready(32541, running, "/demo-layout/");
    } catch (error) {
      startupError = String(error);
    }
    expect(startupError).toContain("basePath");
  } finally {
    await stop(running);
    await project.close();
  }
}, 30000);

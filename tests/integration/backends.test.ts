import { test, expect } from "bun:test";
import { join } from "node:path";
import { cp, mkdir, rm } from "node:fs/promises";
import { fixture, start, ready, stop } from "./support";

test("backends proxy in dev, preview and relocated standalone with build-time targets", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,

    async fetch(request) {
      const url = new URL(request.url);

      if (url.pathname === "/v1/missing") {
        return new Response("API missing", { status: 404 });
      }

      return Response.json({
        path: url.pathname,
        query: url.search,
        method: request.method,
        body: await request.text(),
      });
    },
  });
  const project = await fixture(
    `export default async () => ({
    app:{scope:'test',name:'backends'},basePath:'/frontend',federation:false,
    backends:[{from:'/api/',to:process.env.CHEF_BACKEND_TARGET ?? '${upstream.url.origin}/v1/'}],
    server:{host:'127.0.0.1',port:31992}
  });`,
    undefined,
    `export default {configure(app){return app.get('/api/local',()=> 'local route');}};`,
  );
  const verify = async (prefix: string) => {
    const response = await fetch("http://127.0.0.1:31992/api/users?q=a%2Fb", {
      method: "POST",
      body: "raw payload",
      headers: { "content-type": "application/json" },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      path: `${prefix}/users`,
      query: "?q=a%2Fb",
      method: "POST",
      body: "raw payload",
    });
    expect(await (await fetch("http://127.0.0.1:31992/api/local")).text()).toBe(
      "local route",
    );
    expect((await fetch("http://127.0.0.1:31992/frontend")).status).toBe(200);
    expect(
      (
        await fetch("http://127.0.0.1:31992/apiary", {
          headers: { accept: "application/json" },
        })
      ).status,
    ).toBe(404);
  };

  try {
    for (const command of ["dev", "preview"]) {
      if (command === "preview") {
        const built = await start(project.root, ["build"]).result();

        expect(built.code, built.err).toBe(0);
      }

      const handle = start(project.root, [command]);

      try {
        await ready(31992, handle, "/api/local");
        await verify("/v1");
        const missing = await fetch("http://127.0.0.1:31992/api/missing", {
          headers: { accept: "text/html" },
        });

        expect(missing.status).toBe(404);
        expect(await missing.text()).toBe("API missing");
      } finally {
        await stop(handle);
      }
    }

    const destination = join(project.root, "relocated");

    await mkdir(destination);
    await cp(join(project.root, "dist"), join(destination, "output"), {
      recursive: true,
    });
    await rm(join(project.root, "chef.config.ts"));
    await rm(join(project.root, "src"), { recursive: true });
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(destination, "output/server/index.js"),
      ],
      {
        cwd: destination,
        env: {
          ...process.env,
          CHEF_BACKEND_TARGET: `${upstream.url.origin}/runtime`,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const out = new Response(child.stdout).text();
    const err = new Response(child.stderr).text();
    const handle = {
      p: child,
      result: async () => ({
        code: await child.exited,
        out: await out,
        err: await err,
      }),
    };

    try {
      await ready(31992, handle, "/api/local");
      await verify("/v1");
    } finally {
      await stop(handle);
    }
  } finally {
    await project.close();
    await upstream.stop(true);
  }
}, 45000);

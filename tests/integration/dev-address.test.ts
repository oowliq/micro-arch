import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

const config = `export default {
  app: { scope: 'test', name: 'addresses' }, federation: false,
  dev: { host: '127.0.0.1', port: 32631 },
  server: { host: '0.0.0.0', port: 32632, options: { label: 'shared' },
    headers: { 'X-Shared': { value: 'shared', inherit: true } } },
  security: { csp: true }
};`;

test("dev and production use independent addresses regardless of mode and preserve shared settings", async () => {
  const project = await fixture(
    config,
    undefined,
    `export default {
    routes(app, context) {
      app.get('/address', () => context.command + ':' + context.options.label);
    }
  };`,
  );

  try {
    const built = await start(project.root, [
      "build",
      "--mode",
      "development",
    ]).result();
    expect(built.code, built.err).toBe(0);
    // Preview must keep the address captured by build, even if the config changes.
    await writeFile(
      join(project.root, "chef.config.ts"),
      config.replace("32632", "32634"),
    );
    const development = start(project.root, ["dev", "--mode", "production"]);
    const preview = start(project.root, ["preview", "--mode", "development"]);

    try {
      await Promise.all([
        ready(32631, development, "/address"),
        ready(32632, preview, "/address"),
      ]);
      for (const [command, port] of [
        ["dev", 32631],
        ["preview", 32632],
      ] as const) {
        const response = await fetch(`http://127.0.0.1:${port}/address`);
        expect(await response.text()).toBe(`${command}:shared`);
        expect(response.headers.get("X-Shared")).toBe("shared");
        expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
        if (command === "dev") {
          expect(response.headers.get("Content-Security-Policy")).toContain(
            "ws://127.0.0.1:32631/rsbuild-hmr",
          );
        }
      }
    } finally {
      await Promise.all([stop(development), stop(preview)]);
    }

    for (const command of ["dev", "preview"]) {
      const server = start(project.root, [
        command,
        "--host",
        "127.0.0.1",
        "--port",
        "32633",
      ]);
      try {
        await ready(32633, server, "/address");
        expect(
          await (await fetch("http://127.0.0.1:32633/address")).text(),
        ).toBe(`${command}:shared`);
      } finally {
        await stop(server);
      }
    }

    const child = Bun.spawn(
      [process.execPath, "--no-env-file", "dist/server/index.js"],
      {
        cwd: project.root,
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const out = new Response(child.stdout).text();
    const err = new Response(child.stderr).text();
    const standalone = {
      p: child,
      result: async () => ({
        code: await child.exited,
        out: await out,
        err: await err,
      }),
    };

    try {
      await ready(32632, standalone, "/address");
      expect(await (await fetch("http://127.0.0.1:32632/address")).text()).toBe(
        "start:shared",
      );
    } finally {
      await stop(standalone);
    }
  } finally {
    await project.close();
  }
}, 60000);

test("occupied dev port fails instead of using the production port or another port", async () => {
  const occupied = Bun.serve({
    hostname: "127.0.0.1",
    port: 32631,
    fetch: () => new Response("occupied"),
  });
  const project = await fixture(config);
  const server = start(project.root, ["dev"]);

  try {
    const result = await server.result();
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("32631");
  } finally {
    await stop(server);
    await occupied.stop(true);
    await project.close();
  }
}, 30000);

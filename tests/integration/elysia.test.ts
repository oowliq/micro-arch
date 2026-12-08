import { test, expect } from "bun:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fixture, start, ready, stop } from "./support";

const config = `export default {
 app: { scope: 'test', name: 'elysia' }, basePath: '/test/elysia', federation: false,
 dev: { host: '127.0.0.1', port: 31986 }, server: { host: '127.0.0.1', port: 31986 }
};`;
const serverConfig = `import { message } from './message';
export default { routes(app) { return app.get('/api/message', () => message + ':' + (process.env.CHEF_RUNTIME_TEST ?? 'default')).get('/api/missing', () => new Response('API missing', {status:404})); }
};`;

test("Elysia configure serves API alongside frontend in dev and preview", async () => {
  const project = await fixture(config, undefined, serverConfig);

  try {
    await writeFile(
      join(project.root, "message.ts"),
      'export const message = "closure";',
    );

    for (const mode of ["dev", "preview"]) {
      if (mode === "preview") {
        const result = await start(project.root, ["build"]).result();

        expect(result.code, result.err).toBe(0);
      }

      const process = start(project.root, [mode]);

      try {
        await ready(31986, process, "/test/elysia/api/message");
        expect(
          await (
            await fetch("http://127.0.0.1:31986/test/elysia/api/message")
          ).text(),
        ).toBe("closure:default");
        expect(
          (await fetch("http://127.0.0.1:31986/test/elysia/")).status,
        ).toBe(200);
        expect(
          await (
            await fetch("http://127.0.0.1:31986/test/elysia/api/missing")
          ).text(),
        ).toBe("API missing");

        if (mode === "preview") {
          await writeFile(
            join(project.root, "dist/private.txt"),
            "not-a-public-asset",
          );

          for (const path of [
            "private.txt",
            "server/index.js",
            "missing.js",
            "missing.json",
          ]) {
            expect(
              (await fetch(`http://127.0.0.1:31986/test/elysia/${path}`))
                .status,
            ).toBe(404);
          }
        }
      } finally {
        await stop(process);
      }
    }
  } finally {
    await project.close();
  }
}, 45000);

test("env files supply config and request handlers in dev and preview without embedding secrets", async () => {
  const project = await fixture(
    `
    export default {
      app: { scope: 'test', name: process.env.CHEF_ENV_SERVER_NAME }, federation: false,
      dev: { host: '127.0.0.1', port: 31990 }, server: { host: '127.0.0.1', port: 31990 }
    };
  `,
    "document.body.textContent=import.meta.env.PUBLIC_ENV_MESSAGE;console.log(import.meta.env.CHEF_ENV_SERVER_TOKEN);",
    `const token = process.env.CHEF_ENV_SERVER_TOKEN;
    export default { routes(app) { app.get('/api/env', () => token + ':' + process.env.CHEF_ENV_SERVER_TOKEN); }};`,
  );

  try {
    await writeFile(
      join(project.root, ".env"),
      "CHEF_ENV_SERVER_NAME=env-server\nPUBLIC_ENV_MESSAGE=public-env-sentinel\n",
    );
    await writeFile(
      join(project.root, ".env.development"),
      "CHEF_ENV_SERVER_TOKEN=dev-secret-sentinel\n",
    );
    await writeFile(
      join(project.root, ".env.production"),
      "CHEF_ENV_SERVER_TOKEN=build-secret-sentinel\n",
    );
    for (const command of ["dev", "preview"]) {
      if (command === "preview") {
        const built = await start(project.root, ["build"]).result();

        expect(built.code, built.err).toBe(0);
        const output = join(project.root, "dist");
        const files = await readdir(output, { recursive: true });
        const contents = (
          await Promise.all(
            files
              .filter((name) => name.endsWith(".js"))
              .map((name) => readFile(join(output, name), "utf8")),
          )
        ).join("\n");

        expect(contents).toContain("public-env-sentinel");
        expect(contents).not.toContain("build-secret-sentinel");
        await writeFile(
          join(project.root, ".env.production"),
          "CHEF_ENV_SERVER_TOKEN=preview-secret-sentinel\n",
        );
      }
      const server = start(project.root, [command]);

      try {
        await ready(31990, server, "/api/env");
        const value = await (
          await fetch("http://127.0.0.1:31990/api/env")
        ).text();
        const expected =
          command === "dev" ? "dev-secret-sentinel" : "preview-secret-sentinel";

        expect(value).toBe(`${expected}:${expected}`);
      } finally {
        await stop(server);
      }
    }
  } finally {
    await project.close();
  }
}, 45000);

test("production artifact runs after relocation without project files and reads runtime env", async () => {
  const project = await fixture(config, undefined, serverConfig);
  const destination = join(project.root, "relocated");

  try {
    await mkdir(join(project.root, "public"));
    await writeFile(join(project.root, "public/message.txt"), "public asset");
    await writeFile(
      join(project.root, "message.ts"),
      'export const message = "closure";',
    );
    const result = await start(project.root, ["build"]).result();

    expect(result.code, result.err).toBe(0);
    expect(
      await Bun.file(join(project.root, "dist/server/index.js")).exists(),
    ).toBe(true);
    await mkdir(destination);
    await cp(join(project.root, "dist"), join(destination, "output"), {
      recursive: true,
    });
    await rm(join(project.root, "chef.config.ts"));
    await rm(join(project.root, "message.ts"));
    await rm(join(project.root, "chef.server.ts"));
    await rm(join(project.root, "public"), { recursive: true });
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(destination, "output/server/index.js"),
      ],
      {
        cwd: destination,
        env: { ...process.env, CHEF_RUNTIME_TEST: "runtime-value" },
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
      await ready(31986, handle, "/test/elysia/api/message");
      expect(
        await (
          await fetch("http://127.0.0.1:31986/test/elysia/api/message")
        ).text(),
      ).toBe("closure:runtime-value");
      expect((await fetch("http://127.0.0.1:31986/test/elysia/")).status).toBe(
        200,
      );
      expect(
        await (
          await fetch("http://127.0.0.1:31986/test/elysia/message.txt")
        ).text(),
      ).toBe("public asset");
    } finally {
      await stop(handle);
    }
  } finally {
    await project.close();
  }
}, 30000);

test("production does not import the build config and preserves the server module", async () => {
  const rsbuild = fileURLToPath(
    new URL(
      "../../packages/plugin-rsbuild/node_modules/@rsbuild/core/dist/index.js",
      import.meta.url,
    ),
  );
  const project = await fixture(
    `import {mergeRsbuildConfig} from ${JSON.stringify(rsbuild)};
 const extra = {};
 export default async () => { const buildConfig = mergeRsbuildConfig({},extra); const config = {app:{scope:'test',name:'projection'},federation:false,
 server:{host:'127.0.0.1',port:Number(process.env.CHEF_TEST_PORT ?? 31988)},
 rsbuild:{configure(config){ return mergeRsbuildConfig(config,buildConfig); }}
 }; return config; };`,
    undefined,
    `const value = 'preserved'; export default {async routes(app) { app.get('/api/value', () => value); }};`,
  );

  try {
    const result = await start(project.root, ["build"]).result();

    expect(result.code, result.err).toBe(0);
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(project.root, "dist/server/index.js"),
      ],
      {
        cwd: project.root,
        env: { ...process.env, CHEF_TEST_PORT: "31989" },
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
      await ready(31988, handle, "/api/value");
      expect(
        await (await fetch("http://127.0.0.1:31988/api/value")).text(),
      ).toBe("preserved");
    } finally {
      await stop(handle);
    }
  } finally {
    await project.close();
  }
}, 30000);

test("server build cannot write through a symlink outside output", async () => {
  const { mkdtemp, symlink } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const project = await fixture(
    `export default {app:{scope:'test',name:'safe'},federation:false,rsbuild:{configure(config){config.output.cleanDistPath=false;}}};`,
  );
  const outside = await mkdtemp(join(tmpdir(), "chef-server-neighbor-"));

  try {
    await mkdir(join(project.root, "dist"));
    await writeFile(join(outside, "index.js"), "keep");
    await symlink(
      outside,
      join(project.root, "dist/server"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const result = await start(project.root, ["build"]).result();

    expect(result.code).not.toBe(0);
    expect(await Bun.file(join(outside, "index.js")).text()).toBe("keep");
  } finally {
    await project.close();
    await rm(outside, { recursive: true, force: true });
  }
}, 30000);

test("custom preset and extra Elysia plugin preserve API and CLI overrides", async () => {
  const elysia = fileURLToPath(
    new URL("../../packages/plugin-elysia/dist/index.js", import.meta.url),
  );
  const rsbuild = fileURLToPath(
    new URL("../../packages/plugin-rsbuild/dist/index.js", import.meta.url),
  );
  const source = `import { createElysiaPlugin } from ${JSON.stringify(elysia)};
import { createRsbuildPlugin } from ${JSON.stringify(rsbuild)};
${config.replace("app:", "preset: {plugins:[createRsbuildPlugin()]}, plugins: [createElysiaPlugin()], app:")}`;
  const project = await fixture(source, undefined, serverConfig);

  try {
    await writeFile(
      join(project.root, "message.ts"),
      'export const message = "preset plugin";',
    );

    for (const command of ["dev", "preview"]) {
      if (command === "preview") {
        const built = await start(project.root, [
          "build",
          "--out-dir",
          "custom output",
        ]).result();

        expect(built.code, built.err).toBe(0);
        expect(
          await Bun.file(
            join(project.root, "custom output/server/index.js"),
          ).exists(),
        ).toBe(true);
      }

      const process = start(project.root, [
        command,
        "--port",
        "31987",
        "--host",
        "127.0.0.1",
        ...(command === "preview" ? ["--out-dir", "custom output"] : []),
      ]);

      try {
        await ready(31987, process, "/test/elysia/api/message");
        expect(
          await (
            await fetch("http://127.0.0.1:31987/test/elysia/api/message")
          ).text(),
        ).toBe("preset plugin:default");
      } finally {
        await stop(process);
      }
    }

    await writeFile(
      join(project.root, "chef.config.ts"),
      source.replace(
        "app:",
        "rsbuild: { configure(config) { config.server.port = 4000; } }, app:",
      ),
    );
    const conflict = await start(project.root, [
      "dev",
      "--port",
      "31987",
    ]).result();

    expect(conflict.code).not.toBe(0);
    expect(conflict.err).toContain("параметр CLI port");
  } finally {
    await project.close();
  }
}, 30000);

test("remote env feeds dev and preview while only public values enter client assets", async () => {
  const service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      return Response.json({
        CHEF_REMOTE_APP: "remote-env",
        CHEF_REMOTE_SECRET: "private-remote-" + url.searchParams.get("command"),
        PUBLIC_REMOTE_VALUE: "public-remote-" + url.searchParams.get("mode"),
      });
    },
  });
  const project = await fixture(
    `
    export default { app: { scope: 'test', name: process.env.CHEF_REMOTE_APP }, federation: false,
      dev: { host: '127.0.0.1', port: 32040 }, server: { host: '127.0.0.1', port: 32040 }
    };
  `,
    "document.body.textContent=import.meta.env.PUBLIC_REMOTE_VALUE;console.log(process.env.CHEF_REMOTE_SECRET);",
    `const secret = process.env.CHEF_REMOTE_SECRET;
    export default { routes(app) { app.get('/api/env', () => secret + ':' + process.env.CHEF_REMOTE_SECRET); }};`,
  );

  try {
    await writeFile(
      join(project.root, "chef.env.ts"),
      `export default async ({ mode, command, signal }) => {
      const url = new URL(${JSON.stringify(service.url.href)});
      url.searchParams.set('mode', mode); url.searchParams.set('command', command);
      const response = await fetch(url, { signal });
      return response.json();
    };`,
    );
    for (const command of ["dev", "preview"]) {
      if (command === "preview") {
        const built = await start(project.root, [
          "build",
          "--mode",
          "staging",
        ]).result();

        expect(built.code, built.err).toBe(0);
        const output = join(project.root, "dist");
        const files = await readdir(output, { recursive: true });
        const contents = (
          await Promise.all(
            files
              .filter((name) => name.endsWith(".js"))
              .map((name) => readFile(join(output, name), "utf8")),
          )
        ).join("\n");

        expect(contents).toContain("public-remote-staging");
        expect(contents).not.toContain("private-remote-build");
        expect(files).not.toContain("chef.env.ts");
      }
      const server = start(project.root, [command, "--mode", "staging"]);

      try {
        await ready(32040, server, "/api/env");
        expect(
          await (await fetch("http://127.0.0.1:32040/api/env")).text(),
        ).toBe(`private-remote-${command}:private-remote-${command}`);
      } finally {
        await stop(server);
      }
    }
  } finally {
    service.stop(true);
    await project.close();
  }
}, 45000);

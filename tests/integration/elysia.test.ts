import { test, expect } from "bun:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { fixture, start, ready, stop } from "./support";

const config = `import { message } from './message';
export default {
 app: { scope: 'test', name: 'elysia' }, basePath: '/test/elysia', federation: false,
 server: { host: '127.0.0.1', port: 31986,
   configure(app) { return app.get('/api/message', () => message + ':' + (process.env.ARCH_RUNTIME_TEST ?? 'default')).get('/api/missing', () => new Response('API missing', {status:404})); }
 }
};`;

test("Elysia configure serves API alongside frontend in dev and preview", async () => {
  const project = await fixture(config);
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
        await ready(31986, process, "/api/message");
        expect(
          await (await fetch("http://127.0.0.1:31986/api/message")).text(),
        ).toBe("closure:default");
        expect(
          (await fetch("http://127.0.0.1:31986/test/elysia/")).status,
        ).toBe(200);
        expect(
          await (await fetch("http://127.0.0.1:31986/api/missing")).text(),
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

test("production artifact runs after relocation without project files and reads runtime env", async () => {
  const project = await fixture(config);
  const destination = join(project.root, "relocated");
  try {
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
    await rm(join(project.root, "arch.config.ts"));
    await rm(join(project.root, "message.ts"));
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(destination, "output/server/index.js"),
      ],
      {
        cwd: destination,
        env: { ...process.env, ARCH_RUNTIME_TEST: "runtime-value" },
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
      await ready(31986, handle, "/api/message");
      expect(
        await (await fetch("http://127.0.0.1:31986/api/message")).text(),
      ).toBe("closure:runtime-value");
      expect((await fetch("http://127.0.0.1:31986/test/elysia/")).status).toBe(
        200,
      );
    } finally {
      await stop(handle);
    }
  } finally {
    await project.close();
  }
}, 30000);

test("production excludes build-only imports while preserving an async factory and server closures", async () => {
  const rsbuild = fileURLToPath(
    new URL(
      "../../packages/plugin-rsbuild/node_modules/@rsbuild/core/dist/index.js",
      import.meta.url,
    ),
  );
  const project =
    await fixture(`import {mergeRsbuildConfig} from ${JSON.stringify(rsbuild)};
 const extra = {};
 export default async () => { const buildConfig = mergeRsbuildConfig({},extra); const config = {app:{scope:'test',name:'projection'},federation:false,
 server:{host:'127.0.0.1',port:Number(process.env.ARCH_TEST_PORT ?? 31988),async configure(app) { app.get('/api/value', ()=>'preserved'); }},
 rsbuild:{configure(config){ return mergeRsbuildConfig(config,buildConfig); }}
 }; return config; };`);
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
        env: { ...process.env, ARCH_TEST_PORT: "31989" },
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
      await ready(31989, handle, "/api/value");
      expect(
        await (await fetch("http://127.0.0.1:31989/api/value")).text(),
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
  const outside = await mkdtemp(join(tmpdir(), "arch-server-neighbor-"));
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

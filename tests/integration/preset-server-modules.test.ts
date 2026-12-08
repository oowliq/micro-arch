import { expect, test } from "bun:test";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, ready, start, stop } from "./support";

const cli = pathToFileURL(resolve("packages/cli/dist/index.js")).href;
const names = ["parent", "preset", "extra", "project", "local"];
const marker = "server-module-private-sentinel";

function serverModule(name: string): string {
  return `
    import { appendFileSync } from 'node:fs';
    if (process.env.MODULE_IMPORT_LOG) {
      appendFileSync(process.env.MODULE_IMPORT_LOG, '${name}\\n');
    }
    const marker = '${marker}';
    export default {
      setup(server) {
        return server.onAfterHandle(({ set }) => {
          set.headers['X-Module-Order'] = [set.headers['X-Module-Order'], '${name}'].filter(Boolean).join(',');
        });
      },
      routes(app, context) {
        return app.onBeforeHandle(({ set }) => {
          set.headers['X-Route-${name}'] = 'yes';
        }).get('/${name}', () => '${name}:' + context.options.label + ':' + marker);
      }
    };
  `;
}

for (const command of ["dev", "preview", "standalone"] as const) {
  test(`preset modules compose, remain private and run from the artifact in ${command}`, async () => {
    const project = await fixture(
      `
      import preset from '@example/preset';
      export default {
        app: { scope: 'test', name: 'modules' }, federation: false,
        preset, basePath: '/app',
        dev: { host: '127.0.0.1', port: 31981 }, server: {
          host: '127.0.0.1', port: 31981,
          modules: ['./project-server.ts'], options: { label: 'resolved' }
        }
      };
    `,
      undefined,
      serverModule("local"),
    );
    const packageRoot = join(project.root, "node_modules/@example/preset");
    const importLog = join(project.root, "imports.log");
    const env = { MODULE_IMPORT_LOG: importLog };
    let server: ReturnType<typeof start> | undefined;

    try {
      await mkdir(packageRoot, { recursive: true });
      await writeFile(
        join(packageRoot, "package.json"),
        JSON.stringify({
          name: "@example/preset",
          type: "module",
          exports: { ".": "./index.js", "./server": "./server.js" },
        }),
      );
      await writeFile(
        join(packageRoot, "index.js"),
        `
        import { createDefaultPreset } from ${JSON.stringify(cli)};
        const parent = {
          extends: createDefaultPreset(),
          server: { modules: [import.meta.resolve('./parent.js')] }
        };
        export default {
          extends: parent,
          server: { modules: ['@example/preset/server', import.meta.resolve('./extra.js')] }
        };
      `,
      );
      const moduleFiles = [
        [join(packageRoot, "parent.js"), "parent"],
        [join(packageRoot, "server.js"), "preset"],
        [join(packageRoot, "extra.js"), "extra"],
        [join(project.root, "project-server.ts"), "project"],
      ] as const;
      for (const [filename, name] of moduleFiles) {
        await writeFile(filename, serverModule(name));
      }

      const help = await start(
        project.root,
        ["--help", "--project"],
        env,
      ).result();
      expect(help.code, help.err).toBe(0);
      expect(await Bun.file(importLog).exists()).toBe(false);

      if (command !== "dev") {
        const build = await start(project.root, ["build"], env).result();
        expect(build.code, build.err).toBe(0);
        expect(await Bun.file(importLog).exists()).toBe(false);

        const output = join(project.root, "dist");
        for (const name of await readdir(output, { recursive: true })) {
          if (
            !name.replaceAll("\\", "/").startsWith("server/") &&
            /\.(js|html|json)$/.test(name)
          ) {
            expect(
              await readFile(join(output, name), "utf8"),
              name,
            ).not.toContain(marker);
          }
        }

        // Preview must use the bundle even when the source modules have changed.
        for (const filename of [
          ...moduleFiles.map(([filename]) => filename),
          join(project.root, "chef.server.ts"),
        ]) {
          await writeFile(
            filename,
            "throw new Error('source modules must not execute');",
          );
        }
      }

      if (command === "standalone") {
        const relocated = join(project.root, "relocated server");
        await cp(join(project.root, "dist"), relocated, { recursive: true });
        await rm(join(project.root, "node_modules"), { recursive: true });
        await rm(join(project.root, "chef.config.ts"));
        const subprocess = Bun.spawn(
          [
            process.execPath,
            "--no-env-file",
            join(relocated, "server/index.js"),
          ],
          {
            cwd: relocated,
            env: { ...process.env, ...env },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const out = new Response(subprocess.stdout).text();
        const err = new Response(subprocess.stderr).text();
        server = {
          p: subprocess,
          result: async () => ({
            code: await subprocess.exited,
            out: await out,
            err: await err,
          }),
        };
      } else {
        server = start(project.root, [command], env);
      }

      await ready(31981, server, "/app/local");
      expect(await readFile(importLog, "utf8")).toBe(`${names.join("\n")}\n`);
      for (const name of names) {
        const response = await fetch(`http://127.0.0.1:31981/app/${name}`);
        expect(response.status).toBe(200);
        expect(await response.text()).toBe(`${name}:resolved:${marker}`);
        expect(response.headers.get("X-Module-Order")).toBe(names.join(","));
        for (const owner of names) {
          expect(response.headers.get(`X-Route-${owner}`)).toBe(
            owner === name ? "yes" : null,
          );
        }
      }
      const frontend = await fetch("http://127.0.0.1:31981/app/");
      expect(frontend.status).toBe(200);
      expect(frontend.headers.get("X-Module-Order")).toBe(names.join(","));
      expect(await frontend.text()).not.toContain(marker);
      const hidden = await fetch("http://127.0.0.1:31981/app/server/index.js");
      if (command !== "dev") {
        expect(hidden.status).toBe(404);
      } else {
        expect(hidden.headers.get("content-type")).toContain("text/html");
      }
      expect(await hidden.text()).not.toContain(marker);
    } finally {
      if (server) {
        await stop(server);
      }
      await project.close();
    }
  }, 60000);
}

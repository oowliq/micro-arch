import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cp, mkdir, rm, writeFile, symlink } from "node:fs/promises";
import { fixture, ready, start, stop } from "./support";
import { buildProduction } from "../../packages/plugin-elysia/dist/build";

test("imported presets supply data to the server module in dev and production", async () => {
  const project = await fixture(`
    import {defineConfig} from '@micro-chef/cli';
    import {company} from './company';
    export default defineConfig({preset:company,app:{name:'preset-server'},dev:{port:31969},server:{port:31969}});
  `);
  try {
    await mkdir(join(project.root, "node_modules/@micro-chef"), {
      recursive: true,
    });
    await symlink(
      resolve("packages/cli"),
      join(project.root, "node_modules/@micro-chef/cli"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await writeFile(
      join(project.root, "company.ts"),
      `
      import {definePreset,createDefaultPreset} from '@micro-chef/cli';

      export const company=definePreset({extends:createDefaultPreset({federation:false}),app:{scope:'test'},dev:{host:'127.0.0.1'},server:{host:'127.0.0.1',options:{message:'company-handler'}},
        configTransformers:[async (config,context)=>{await Bun.write(context.root+'/prepared',context.command);return config;}],
        plugins:[{id:'company',apiVersion:1,setup(){}}]
      });
    `,
    );
    await writeFile(
      join(project.root, "chef.server.ts"),
      "export default { routes(app,context){return app.get('/api/preset',()=>context.options.message);}};",
    );
    for (const command of ["dev", "preview"]) {
      if (command === "preview") {
        const built = await start(project.root, ["build", "--debug"]).result();
        expect(built.code, built.err).toBe(0);
      }
      const process = start(project.root, [command]);
      try {
        await ready(31969, process, "/api/preset");
        expect(
          await (await fetch("http://127.0.0.1:31969/api/preset")).text(),
        ).toBe("company-handler");
        expect(await Bun.file(join(project.root, "prepared")).text()).toBe(
          command,
        );
      } finally {
        await stop(process);
      }
    }
  } finally {
    await project.close();
  }
}, 45000);

test("direct production builds use explicitly supplied backend settings", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      return new Response(new URL(request.url).pathname);
    },
  });
  const project = await fixture(`export default {
    server:{host:'127.0.0.1'},
    backends:[{from:'/api',to:${JSON.stringify(`${upstream.url.origin}/original`)}}]
  };`);

  try {
    const directory = join(project.root, "dist");
    await mkdir(directory);
    await writeFile(join(directory, "index.html"), "<p>ready</p>");
    await buildProduction(project.root, directory, {
      backends: [{ from: "/api", to: `${upstream.url.origin}/original` }],
      base: "/",
      host: "127.0.0.1",
      port: 31967,
      mode: "production",
      origins: [],
      headers: {},
      silent: true,
    });
    const production = await import(
      pathToFileURL(join(directory, "server/index.js")).href
    );
    const server = await production.start();
    try {
      expect(
        await (await fetch("http://127.0.0.1:31967/api/value")).text(),
      ).toBe("/original/value");
    } finally {
      await server.close();
    }
  } finally {
    await project.close();
    await upstream.stop(true);
  }
}, 30000);

test("target selects build-time backends independently of mode and survives preview and relocation", async () => {
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      return new Response(new URL(request.url).pathname);
    },
  });
  const project = await fixture(`
    const transform = async (config, context) => {
          const previous = await Bun.file(context.root + '/calls').text().catch(() => '');
          await Bun.write(context.root + '/calls', previous + context.command + ':' + context.mode + ':' + context.target + '\\n');
          return { ...config, dev:{...config.dev,port:31965}, server:{...config.server,port:31965}, backends: [{from:'/api', to:${JSON.stringify(upstream.url.origin)} + '/' + context.mode + '/' + context.target}] };
    };
    export default {
      app: {scope:'test',name:'transform'}, federation:false,
      configTransformers: [transform],
      backends:[{from:'/api',to:'https://{{BACKEND}}/v1'}],
      dev: { host:'127.0.0.1',port:31968 }, server:{host:'127.0.0.1',port:31968}
    };
  `);

  try {
    const development = start(project.root, ["dev"]);
    try {
      await ready(31965, development, "/api/ready");
      expect(
        await (await fetch("http://127.0.0.1:31965/api/value")).text(),
      ).toBe("/development/standalone/value");
    } finally {
      await stop(development);
    }

    for (const target of ["standalone", "kubernetes"]) {
      const built = await start(project.root, [
        "build",
        "--mode",
        "staging",
        "--target",
        target,
        "--debug",
      ]).result();
      expect(built.code, built.err).toBe(0);
      const otherTarget = target === "standalone" ? "kubernetes" : "standalone";
      const preview = start(project.root, [
        "preview",
        "--mode",
        "other",
        "--target",
        otherTarget,
      ]);
      try {
        await ready(31965, preview, "/api/ready");
        expect(
          await (await fetch("http://127.0.0.1:31965/api/value")).text(),
        ).toBe(`/staging/${target}/value`);
      } finally {
        await stop(preview);
      }
    }

    expect(await Bun.file(join(project.root, "calls")).text()).toBe(
      "dev:development:standalone\nbuild:staging:standalone\npreview:other:kubernetes\nbuild:staging:kubernetes\npreview:other:standalone\n",
    );
    const relocated = join(project.root, "relocated");
    await mkdir(relocated);
    await cp(join(project.root, "dist"), join(relocated, "dist"), {
      recursive: true,
    });
    await rm(join(project.root, "chef.config.ts"));
    await rm(join(project.root, "src"), { recursive: true });
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        join(relocated, "dist/server/index.js"),
      ],
      {
        cwd: relocated,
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
      await ready(31965, standalone, "/api/ready");
      expect(
        await (await fetch("http://127.0.0.1:31965/api/value")).text(),
      ).toBe("/staging/kubernetes/value");
      expect(await Bun.file(join(relocated, "calls")).exists()).toBe(false);
    } finally {
      await stop(standalone);
    }
  } finally {
    await project.close();
    await upstream.stop(true);
  }
}, 60000);

test("default federation consumes transformed exposes instead of pre-setup options", async () => {
  const project = await fixture(
    `
    export default {
      app: {scope:'test',name:'transformed'}, federation:{},
      configTransformers:[config => ({
          ...config, federation:{exposes:{'./value':'./src/index.ts'}}
        })]
    };
  `,
    "export const value = 42;",
  );
  try {
    await writeFile(
      join(project.root, "chef.env.ts"),
      "export default () => ({CHEF_TYPES_DISABLED:'true'});",
    );
    const built = await start(project.root, ["build"]).result();
    expect(built.code, built.err).toBe(0);
    const manifest = await Bun.file(
      join(project.root, "dist/mf-manifest.json"),
    ).json();
    expect(manifest.exposes).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "value" })]),
    );
  } finally {
    await project.close();
  }
}, 30000);

import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdir, writeFile, rm, cp, symlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { buildProduction } from "../../packages/plugin-elysia/dist/build";
import { fixture, start, ready, stop } from "./support";

test("server module uses transformed data in dev and a standalone build without evaluating build config again", async () => {
  const project = await fixture(`
    export default {
      app:{scope:'test',name:'server-module'}, federation:false,
      dev: { host:'127.0.0.1',port:32051 }, server:{host:'127.0.0.1',port:32051},
      configTransformers:[(config,context)=>({...config,server:{...config.server,options:{label:context.mode}}})]
    };
  `);
  try {
    await mkdir(join(project.root, "config"));
    await cp(
      join(project.root, "chef.config.ts"),
      join(project.root, "config/custom.ts"),
    );
    await rm(join(project.root, "chef.config.ts"));
    await writeFile(
      join(project.root, "message.ts"),
      "export const message = 'closure';",
    );
    await writeFile(
      join(project.root, "chef.server.ts"),
      `
      import {message} from './message';
      await Bun.write('server-imported','yes');
      export default { routes(app,context) {
        if (!Object.isFrozen(context.options)) { throw new Error('server options must be immutable'); }
        return app.get('/api/value',()=>message+':'+context.options.label);
      }};
    `,
    );
    const development = start(project.root, [
      "dev",
      "--config",
      "config/custom.ts",
    ]);
    try {
      await ready(32051, development, "/api/value");
      expect(
        await (await fetch("http://127.0.0.1:32051/api/value")).text(),
      ).toBe("closure:development");
    } finally {
      await stop(development);
    }

    await rm(join(project.root, "server-imported"));
    const built = await start(project.root, [
      "build",
      "--mode",
      "staging",
      "--config",
      "config/custom.ts",
    ]).result();
    expect(built.code, built.err).toBe(0);
    expect(await Bun.file(join(project.root, "server-imported")).exists()).toBe(
      false,
    );
    await writeFile(
      join(project.root, "chef.server.ts"),
      "throw new Error('current server module must not load');",
    );
    const preview = start(project.root, [
      "preview",
      "--mode",
      "other",
      "--config",
      "config/custom.ts",
    ]);
    try {
      await ready(32051, preview, "/api/value");
      expect(
        await (await fetch("http://127.0.0.1:32051/api/value")).text(),
      ).toBe("closure:staging");
    } finally {
      await stop(preview);
    }

    const relocated = join(project.root, "relocated");
    await cp(join(project.root, "dist"), relocated, { recursive: true });
    await rm(join(project.root, "config"), { recursive: true });
    await rm(join(project.root, "chef.server.ts"));
    await rm(join(project.root, "message.ts"));
    const child = Bun.spawn(
      [process.execPath, "--no-env-file", join(relocated, "server/index.js")],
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
      await ready(32051, standalone, "/api/value");
      expect(
        await (await fetch("http://127.0.0.1:32051/api/value")).text(),
      ).toBe("closure:staging");
    } finally {
      await stop(standalone);
    }
  } finally {
    await project.close();
  }
}, 45000);

test("project help ignores a broken server module but dev rejects its invalid export", async () => {
  const project = await fixture(
    "export default {app:{scope:'test',name:'lazy'},federation:false};",
  );
  try {
    await writeFile(
      join(project.root, "chef.server.ts"),
      "throw new Error('server import sentinel'); export default {};",
    );
    const help = await start(project.root, ["dev", "--help"]).result();
    expect(help.code, help.err).toBe(0);
    await writeFile(
      join(project.root, "chef.server.ts"),
      "export default {configure:42};",
    );
    const dev = await start(project.root, ["dev"]).result();
    expect(dev.code).not.toBe(0);
    expect(dev.err).toContain("chef.server.ts");
  } finally {
    await project.close();
  }
}, 30000);

const productionSettings = {
  base: "/",
  host: "127.0.0.1",
  port: 32053,
  mode: "production",
  origins: [],
  headers: {},
  silent: true,
};

test("direct server builds reject options that would lose data in the snapshot", async () => {
  const project = await fixture("export default {};");
  try {
    const directory = join(project.root, "dist");
    await mkdir(directory);
    for (const options of [{ ratio: -0 }, JSON.parse('{"__proto__":1}')]) {
      await expect(
        buildProduction(project.root, directory, {
          ...productionSettings,
          options,
        }),
      ).rejects.toThrow("server.options");
    }
  } finally {
    await project.close();
  }
});

test("server build rejects removal of managed CSP before creating an artifact", async () => {
  const project = await fixture("export default {};");
  try {
    await mkdir(join(project.root, "dist"));
    await expect(
      buildProduction(project.root, join(project.root, "dist"), {
        ...productionSettings,
        csp: { name: "Content-Security-Policy", value: "default-src 'none'" },
        responseHeaders: {
          "Content-Security-Policy": { value: null, inherit: false },
        },
      }),
    ).rejects.toThrow("security.csp");
  } finally {
    await project.close();
  }
});

test("an existing module exporting undefined is invalid in production", async () => {
  const project = await fixture(
    "export default {};",
    undefined,
    "export default undefined;",
  );
  try {
    const directory = join(project.root, "dist");
    await mkdir(directory);
    await buildProduction(project.root, directory, productionSettings);
    const artifact = await import(
      pathToFileURL(join(directory, "server/index.js")).href
    );
    await expect(
      (async () => {
        const server = await artifact.start();
        await server.close();
      })(),
    ).rejects.toThrow("chef.server.ts");
  } finally {
    await project.close();
  }
});

test("server bundles reject direct and symlink imports of the active main config", async () => {
  for (const alias of [false, true]) {
    const project = await fixture("export default {};");
    try {
      await mkdir(join(project.root, "config"));
      const mainConfig = join(project.root, "config/custom.ts");
      await writeFile(
        mainConfig,
        "export const label='build-only'; export default {}; ",
      );
      if (alias) {
        await symlink(mainConfig, join(project.root, "alias.ts"), "file");
      }
      await writeFile(
        join(project.root, "chef.server.ts"),
        `
        import {label} from '${alias ? "./alias" : "./config/custom"}';
        export default { routes(app){return app.get('/test',()=>label);}};
      `,
      );
      const directory = join(project.root, "dist");
      await mkdir(directory);
      await expect(
        buildProduction(
          project.root,
          directory,
          productionSettings,
          mainConfig,
        ),
      ).rejects.toThrow();
    } finally {
      await project.close();
    }
  }
});

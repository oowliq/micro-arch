import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { fixture, ready, start, stop } from "./support";

const outputMutations = [
  ["configure", `config.output.distPath = { root: "custom-output" };`],
  [
    "modifyRsbuildConfig",
    `config.plugins.push({
    name: "redirect-output",
    setup(api) {
      api.modifyRsbuildConfig((native) => {
        native.output.distPath = { root: "custom-output" };
      });
    },
  });`,
  ],
  [
    "modifyRspackConfig",
    `config.plugins.push({
    name: "redirect-output",
    setup(api) {
      api.modifyRspackConfig((native) => {
        native.output.path = outputDirectory;
      });
    },
  });`,
  ],
  [
    "Rsbuild cleanup root",
    `config.plugins.push({
    name: "redirect-cleanup",
    setup(api) {
      api.modifyRsbuildConfig((native) => {
        native.output.distPath = { root: "custom-output" };
      });
      api.modifyRspackConfig((native) => {
        native.output.path = context.config.output.dir;
      });
    },
  });`,
  ],
  [
    "onBeforeCreateCompiler",
    `config.plugins.push({
    name: "redirect-output",
    setup(api) {
      api.onBeforeCreateCompiler({
        order: "post",
        handler({ bundlerConfigs }) {
          for (const native of bundlerConfigs) {
            native.output.path = outputDirectory;
          }
        },
      });
    },
  });`,
  ],
] as const;

test("CLI resolves the output directory after applying explicit overrides", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "override" },
    federation: false,
    output: { dir: "." },
  };`);

  try {
    const result = await start(project.root, [
      "build",
      "--out-dir",
      "dist",
    ]).result();
    expect(result.code, result.err).toBe(0);
    expect(await Bun.file(join(project.root, "dist/index.html")).exists()).toBe(
      true,
    );
  } finally {
    await project.close();
  }
});

test.each(["server.modules", "chef.server.ts", "--config", "--out-dir"])(
  "build protects %s before cleaning or writing output",
  async (source) => {
    const config = `export default {
      app: { scope: "test", name: "protected" }, federation: false,
      output: { dir: "${source === "--out-dir" ? "dist" : "inputs"}" },
      server: { modules: ${source === "server.modules" || source === "--out-dir" ? '["./inputs/module.ts"]' : "[]"} }
    };`;
    const project = await fixture(config);
    try {
      const inputs = join(project.root, "inputs");
      const module = join(inputs, "module.ts");
      await mkdir(inputs);
      await writeFile(module, config);
      await writeFile(join(inputs, "previous.txt"), "preserve");
      const args = ["build"];
      if (source === "--config") {
        args.push("--config", "inputs/module.ts");
      } else if (source === "--out-dir") {
        await symlink(inputs, join(project.root, "alias"), "junction");
        args.push("--out-dir", "alias");
      } else if (source === "chef.server.ts") {
        await symlink(module, join(project.root, "chef.server.ts"), "file");
      }

      const built = await start(project.root, args).result();
      expect(built.code, built.err).toBe(2);
      expect(built.err).toContain("output.dir");
      expect(await readFile(module, "utf8")).toBe(config);
      expect(await readFile(join(inputs, "previous.txt"), "utf8")).toBe(
        "preserve",
      );
      expect(await Bun.file(join(inputs, "index.html")).exists()).toBe(false);
    } finally {
      await project.close();
    }
  },
);

test("build rejects a project metadata directory before cleaning it", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "metadata" },
    federation: false,
    output: { dir: ".git" },
  };`);

  try {
    await mkdir(join(project.root, ".git"));
    await writeFile(join(project.root, ".git/keep.txt"), "keep");
    const result = await start(project.root, ["build"]).result();
    expect(result.code, result.err).toBe(2);
    expect(result.err).toContain("служебный каталог");
    expect(await readFile(join(project.root, ".git/keep.txt"), "utf8")).toBe(
      "keep",
    );
  } finally {
    await project.close();
  }
});

test("public files are checked against the output root and server reservations before cleanup", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "public" }, federation: false
  };`);
  try {
    const source = join(project.root, "public/server/index.js");
    await mkdir(join(project.root, "public/server"), { recursive: true });
    await writeFile(source, "preserve");
    const overlap = await start(project.root, [
      "build",
      "--out-dir",
      "public",
    ]).result();
    expect(overlap.code, overlap.err).toBe(2);
    expect(overlap.err).toContain("server.publicDir");
    expect(await readFile(source, "utf8")).toBe("preserve");

    const reserved = await start(project.root, ["build"]).result();
    expect(reserved.code, reserved.err).toBe(2);
    expect(reserved.err).toContain("зарезервирован");
    expect(
      await Bun.file(join(project.root, "dist/server/index.js")).exists(),
    ).toBe(false);
  } finally {
    await project.close();
  }
});

test("build rejects public/__chef/meta.json before cleaning previous output", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "metadata" }, federation: false
  };`);
  try {
    const previous = join(project.root, "dist/__chef/meta.json");
    await Bun.write(previous, "previous");
    await Bun.write(join(project.root, "public/__chef/meta.json"), "conflict");

    const build = await start(project.root, ["build"]).result();
    expect(build.code, build.err).toBe(2);
    expect(build.err).toContain("__chef/meta.json");
    expect(await readFile(previous, "utf8")).toBe("previous");
  } finally {
    await project.close();
  }
});

for (const [name, mutation] of [
  [
    "JS directory",
    `config.output.distPath.js = "../neighbor"; config.output.filename = { js: "keep.js" };`,
  ],
  [
    "plugin asset",
    `config.plugins.push({ name: "extra-file", setup(api) {
    api.modifyRspackConfig((native, { rspack }) => {
      native.plugins.push({ apply(compiler) {
        compiler.hooks.emit.tap("extra-file", (compilation) => {
          compilation.emitAsset("../neighbor/keep.js", new rspack.sources.RawSource("changed"));
        });
      }});
    });
  }});`,
  ],
] as const) {
  test(`build checks final output paths for ${name} before writing files`, async () => {
    const project = await fixture(`export default {
      app: { scope: "test", name: "paths" },
      federation: false,
      rsbuild: { configure(config) { ${mutation} } },
    };`);

    try {
      await mkdir(join(project.root, "neighbor"));
      await writeFile(join(project.root, "neighbor/keep.js"), "keep");
      const result = await start(project.root, ["build"]).result();
      expect(result.code, result.err).not.toBe(0);
      expect(result.err).toContain("Путь клиентского файла");
      expect(
        await readFile(join(project.root, "neighbor/keep.js"), "utf8"),
      ).toBe("keep");
      expect(
        await Bun.file(join(project.root, "dist/index.html")).exists(),
      ).toBe(false);
    } finally {
      await project.close();
    }
  });
}

test("build rejects frontend files in a directory reserved by the server provider", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "reserved" },
    federation: false,
    rsbuild: { configure(config) { config.output.distPath.js = "server"; } },
  };`);

  try {
    const result = await start(project.root, ["build"]).result();
    expect(result.code, result.err).not.toBe(0);
    expect(result.err).toContain("зарезервирован");
    expect(await Bun.file(join(project.root, "dist/index.html")).exists()).toBe(
      false,
    );
  } finally {
    await project.close();
  }
});

test("build retains its output root after native compiler initialization", async () => {
  const project = await fixture(`
    import { resolve } from "node:path";
    export default {
      app: { scope: "test", name: "compiler-output" },
      federation: false,
      rsbuild: { configure(config, context) {
        config.tools = { rspack(native) {
          native.plugins.push({ apply(compiler) {
            compiler.options.output.path = resolve(context.root, "neighbor");
          }});
        }};
      }},
    };
  `);
  try {
    await mkdir(join(project.root, "neighbor"));
    await writeFile(join(project.root, "neighbor/keep.txt"), "keep");
    const result = await start(project.root, ["build"]).result();
    expect(result.code, result.err).not.toBe(0);
    expect(result.err).toMatch(/output\.dir.*--out-dir/);
    expect(await readdir(join(project.root, "neighbor"))).toEqual(["keep.txt"]);
  } finally {
    await project.close();
  }
});

for (const [phase, mutation] of outputMutations) {
  test(`${phase} cannot redirect output or clean another directory`, async () => {
    const project = await fixture(`
      import { resolve } from "node:path";
      export default {
        app: { scope: "test", name: "output" },
        federation: false,
        rsbuild: {
          configure(config, context) {
            const outputDirectory = resolve(context.root, "custom-output");
            ${mutation}
          },
        },
      };
    `);

    try {
      const redirectedOutput = join(project.root, "custom-output");

      await mkdir(redirectedOutput);
      await writeFile(join(redirectedOutput, "keep.txt"), "keep");
      const result = await start(project.root, ["build"]).result();

      expect(result.code).toBe(2);
      expect(result.err).toMatch(/output\.dir.*--out-dir/);
      expect(await readFile(join(redirectedOutput, "keep.txt"), "utf8")).toBe(
        "keep",
      );
      expect(await readdir(redirectedOutput)).toEqual(["keep.txt"]);
      expect(
        await Bun.file(join(project.root, "dist/index.html")).exists(),
      ).toBe(false);
    } finally {
      await project.close();
    }
  });
}

for (const useOverride of [false, true]) {
  test(`build and preview share ${useOverride ? "--out-dir" : "output.dir"}`, async () => {
    const port = useOverride ? 31842 : 31841;
    const project = await fixture(`export default {
      app: { scope: "test", name: "output" },
      federation: false,
      output: { dir: "configured-output" },
      server: { host: "127.0.0.1", port: ${port} },
      rsbuild: { configure(config) { config.output.distPath.js = "assets/scripts"; } },
    };`);
    const options = useOverride ? ["--out-dir", "cli-output"] : [];
    const outputDirectory = useOverride ? "cli-output" : "configured-output";

    try {
      const build = await start(project.root, ["build", ...options]).result();

      expect(build.code).toBe(0);
      expect(
        await Bun.file(
          join(project.root, outputDirectory, "server/index.js"),
        ).exists(),
      ).toBe(true);
      const preview = start(project.root, ["preview", ...options]);

      try {
        await ready(port, preview);
        const response = await fetch(`http://127.0.0.1:${port}/`);

        expect(response.status).toBe(200);
        const html = await response.text();
        const script = html.match(/src="(\/assets\/scripts\/[^" ]+\.js)"/);
        expect(script).not.toBeNull();
        const asset = await fetch(
          new URL(script?.[1] ?? "", `http://127.0.0.1:${port}/`),
        );
        expect(asset.status).toBe(200);
        expect(await asset.text()).toContain("hello");
      } finally {
        await stop(preview);
      }
    } finally {
      await project.close();
    }
  }, 30000);
}

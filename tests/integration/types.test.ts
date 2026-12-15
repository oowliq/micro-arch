import { expect, test } from "bun:test";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, start } from "./support";

const envPlugin = pathToFileURL(
  resolve("packages/plugin-env-types/dist/index.js"),
).href;

test.each([undefined, "", "development", "production"])(
  "types preserves NODE_ENV=%p and the log format after CSS compilation",
  async (nodeEnv) => {
    const project = await fixture(`
      ${nodeEnv === undefined ? "delete process.env.NODE_ENV;" : ""}
      const original = process.env.NODE_ENV;
      export default {
        app: { scope: "test", name: "types" },
        plugins: [{
          id: "test:env",
          apiVersion: 1,
          setup(api) {
            api.hooks.register("afterCommand", () => {
              if (process.env.NODE_ENV !== original) {
                throw new Error("CSS compilation changed NODE_ENV");
              }
            });
          },
        }],
      };`);

    try {
      await writeFile(
        join(project.root, "src/card.module.css"),
        ".card { color: red }",
      );
      const env = nodeEnv === undefined ? undefined : { NODE_ENV: nodeEnv };
      const { code, out, err } = await start(
        project.root,
        ["types"],
        env,
      ).result();
      expect(code, err).toBe(0);
      expect(out).toContain("Типы CSS Modules обновлены");
      if (nodeEnv === "production") {
        expect(JSON.parse(out)["service.environment"]).toBe("production");
      } else {
        expect(out).toStartWith("INFO ");
      }
    } finally {
      await project.close();
    }
  },
);

test("types keeps compiler and CLI errors in text when NODE_ENV is unset", async () => {
  const project = await fixture(`
    delete process.env.NODE_ENV;
    export default { app: { scope: "test", name: "types" } };`);
  try {
    await writeFile(
      join(project.root, "src/card.module.scss"),
      '@error "invalid styles";',
    );
    const { code, err } = await start(project.root, ["types"]).result();
    expect(code).toBe(1);
    expect(err).toContain("invalid styles");
    expect(err).toContain("chef:types:css");
    expect(err).not.toContain('"@timestamp"');
  } finally {
    await project.close();
  }
});

test("types generates env and CSS declarations without federation or application output", async () => {
  const project = await fixture(
    `
    import { createEnvTypesPlugin } from ${JSON.stringify(envPlugin)};
    export default {
      app: { scope: "test", name: "types" },
      federation: false,
      plugins: [createEnvTypesPlugin()],
      rsbuild: { configure() { throw new Error("Application build started"); } },
    };`,
    'import "./missing";',
  );
  const file = (name: string) => join(project.root, name);

  try {
    await mkdir(file("dist"));
    await writeFile(file("dist/keep.module.css"), ".keep { color: red }");
    await mkdir(file("public"));
    await writeFile(file("public/skip.module.css"), ".skip { color: red }");
    await writeFile(file(".env.example"), "PUBLIC_TITLE=sample");
    await writeFile(
      file("src/plain.module.css"),
      ".page-header { color: red }",
    );
    await writeFile(
      file("src/theme.module.scss"),
      ".card { &Title { color: blue } }",
    );
    await writeFile(file("src/menu.module.sass"), ".menu\n  color: green\n");
    const help = await start(project.root, ["types", "--help"]).result();
    expect(help.out).toContain("--exclude");
    expect(await Bun.file(file("src/env.d.ts")).exists()).toBe(false);

    const generated = await start(project.root, ["types"]).result();
    expect(generated.code, generated.err).toBe(0);
    expect(await readFile(file("src/variables.d.ts"), "utf8")).toContain(
      "PUBLIC_TITLE",
    );
    expect(await readFile(file("src/plain.module.css.d.ts"), "utf8")).toContain(
      "pageHeader",
    );
    expect(
      await readFile(file("src/theme.module.scss.d.ts"), "utf8"),
    ).toContain("cardTitle");
    expect(await readFile(file("src/menu.module.sass.d.ts"), "utf8")).toContain(
      "menu",
    );
    expect(await readdir(file("dist"))).toEqual(["keep.module.css"]);
    expect(await readdir(file("public"))).toEqual(["skip.module.css"]);
    await writeFile(file("src/plain.module.css"), ".newButton { color: red }");
    const updated = await start(project.root, [
      "types",
      "--exclude",
      "env",
    ]).result();
    expect(updated.code, updated.err).toBe(0);
    expect(await readFile(file("src/plain.module.css.d.ts"), "utf8")).toContain(
      "newButton",
    );
  } finally {
    await project.close();
  }
}, 15000);

test("types validates exclusions before generation and skips only requested stages", async () => {
  const project = await fixture(`
    import { createEnvTypesPlugin } from ${JSON.stringify(envPlugin)};
    export default {
      app: { scope: "test", name: "types" },
      federation: { remotes: ["@test/missing"] },
      plugins: [createEnvTypesPlugin()],
    };`);
  const env = Bun.file(join(project.root, "src/env.d.ts"));
  const css = join(project.root, "src/style.module.css");
  const declaration = Bun.file(`${css}.d.ts`);

  try {
    await writeFile(css, ".button { color: blue }");
    for (const exclude of ["mf,typo", "css,", ""]) {
      const invalid = await start(project.root, [
        "types",
        "--exclude",
        exclude,
      ]).result();
      expect(invalid.code, invalid.err).toBe(2);
      expect(invalid.err).toContain("--exclude");
    }
    expect(await env.exists()).toBe(false);
    expect(await declaration.exists()).toBe(false);
    const skipped = await start(project.root, [
      "types",
      "--exclude=mf,css,env",
    ]).result();
    expect(skipped.code, skipped.err).toBe(0);
    expect(await env.exists()).toBe(false);
    expect(await declaration.exists()).toBe(false);
    const partial = await start(project.root, [
      "types",
      "--exclude",
      "mf, css",
    ]).result();
    expect(partial.code, partial.err).toBe(0);
    expect(await env.exists()).toBe(true);
    expect(await declaration.exists()).toBe(false);
  } finally {
    await project.close();
  }
});

test("types preserves manual CSS declarations and stops before federation on error", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "types" },
    federation: { remotes: ["@test/missing"] },
  };`);
  const style = join(project.root, "widget.module.css");
  const declaration = `${style}.d.ts`;
  try {
    await writeFile(style, ".widget { color: red }");
    await writeFile(declaration, "export default {};");
    const failed = await start(project.root, ["types"]).result();
    expect(failed.code).toBe(1);
    expect(failed.err).toContain("widget.module.css.d.ts");
    expect(failed.err).not.toContain("typesOrigin");
    expect(await readFile(declaration, "utf8")).toBe("export default {};");
  } finally {
    await project.close();
  }
});

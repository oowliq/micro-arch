import { expect, test } from "bun:test";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, ready, start, stop } from "./support";

const pluginEntry = pathToFileURL(
  resolve("packages/plugin-tailwind/dist/index.js"),
).href;

test("help skips an invalid Tailwind config and build reports the compilation error", async () => {
  const project = await fixture(
    `
    import { createTailwindPlugin } from ${JSON.stringify(pluginEntry)};
    export default {
      app: { scope: "test", name: "tailwind-lazy" },
      federation: false,
      plugins: [createTailwindPlugin()],
    };`,
    'import "./styles.css";',
  );

  try {
    await writeFile(
      join(project.root, "tailwind.config.cjs"),
      'throw new Error("tailwind-config-invalid");',
    );
    await writeFile(
      join(project.root, "src/styles.css"),
      "@tailwind utilities;",
    );
    const help = await start(project.root, ["--help"]).result();
    expect(help.code, help.err).toBe(0);
    expect(help.out).toContain("preview");

    const build = await start(project.root, ["build"]).result();
    expect(build.code).not.toBe(0);
    expect(build.err + build.out).toContain("tailwind-config-invalid");
  } finally {
    await project.close();
  }
}, 45000);

test.each(["build", "dev"])(
  "%s compiles Tailwind 3 with bundled PostCSS and preserves custom plugins",
  async (command) => {
    const port = 32178;
    const project = await fixture(
      `
      import { createTailwindPlugin } from ${JSON.stringify(pluginEntry)};
      export default {
        app: { scope: "test", name: "tailwind" },
        federation: false,
        dev: { host: "127.0.0.1", port: ${port} },
        plugins: [createTailwindPlugin()],
        rsbuild: { configure(config) {
          config.tools.postcss.push((options, { addPlugins }) => {
            addPlugins({ postcssPlugin: "test:custom", Declaration(declaration) {
              if (declaration.prop === "--custom-postcss") {
                declaration.value = "processed";
              }
            } });
          });
        } },
      };`,
      'import "./styles.css"; document.body.className = "p-chef flex";',
    );

    try {
      await writeFile(
        join(project.root, "tailwind.config.ts"),
        `
        export default {
          content: { relative: true, files: ["./src/**/*.ts"] },
          theme: { extend: { spacing: { chef: "37px" } } },
        };`,
      );
      await writeFile(
        join(project.root, "postcss.config.cjs"),
        `
        module.exports = { plugins: [{ postcssPlugin: "test:external", Declaration(declaration) {
          if (declaration.prop === "--external-postcss") {
            declaration.value = "preserved";
          }
        } }] };`,
      );
      await writeFile(
        join(project.root, "src/styles.css"),
        "@tailwind utilities; .applied { @apply p-chef; --custom-postcss: original; --external-postcss: original; }",
      );

      if (command === "build") {
        const build = await start(project.root, ["build"]).result();
        expect(build.code, build.err).toBe(0);
        const directory = join(project.root, "dist/static/css");
        const styles = (
          await Promise.all(
            (await readdir(directory)).map((file) =>
              readFile(join(directory, file), "utf8"),
            ),
          )
        ).join("\n");
        expect(styles).toContain(".p-chef");
        expect(styles).toContain("padding:37px");
        expect(styles).toContain("display:flex");
        expect(styles).toContain("--custom-postcss:processed");
        expect(styles).toContain("--external-postcss:preserved");
        expect(styles).not.toContain("@tailwind");
        expect(styles).not.toContain("@apply");
      } else {
        const development = start(project.root, ["dev"]);
        try {
          await ready(port, development);
          const response = await fetch(
            `http://127.0.0.1:${port}/static/css/index.css`,
          );
          expect(response.ok).toBe(true);
          const styles = await response.text();
          expect(styles).toContain(".p-chef");
          expect(styles).toContain("37px");
          expect(styles).toContain("processed");
          expect(styles).toContain("preserved");
        } finally {
          await stop(development);
        }
      }
    } finally {
      await project.close();
    }
  },
  45000,
);

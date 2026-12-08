import { expect, test } from "bun:test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test.each(["build", "dev"])(
  "%s compiles Sass and generates CSS Modules declarations without configuration",
  async (command) => {
    const port = 32165;
    const project = await fixture(
      `export default {
        app: { scope: "test", name: "styles" },
        federation: false,
        dev: { host: "127.0.0.1", port: ${port} }, server: { host: "127.0.0.1", port: ${port} },
      };`,
      `import css from "./plain.module.css";
       import scss from "./theme.module.scss";
       import sass from "./layout.module.sass";
       document.body.className = [css.plain, scss.theme, sass.layout].join(" ");`,
    );

    try {
      await writeFile(
        join(project.root, "src/plain.module.css"),
        ".plain { color: red; }",
      );
      await writeFile(
        join(project.root, "src/theme.module.scss"),
        "$gap: 17px; .theme { padding: $gap; }",
      );
      await writeFile(
        join(project.root, "src/layout.module.sass"),
        "$gap: 23px\n.layout\n  margin: $gap\n",
      );

      if (command === "build") {
        const build = await start(project.root, ["build"]).result();

        expect(build.code, build.err).toBe(0);
        const cssDirectory = join(project.root, "dist/static/css");
        const styles = (
          await Promise.all(
            (await readdir(cssDirectory)).map((file) =>
              readFile(join(cssDirectory, file), "utf8"),
            ),
          )
        ).join("\n");

        expect(styles).toContain("padding:17px");
        expect(styles).toContain("margin:23px");
        const manifest = await Bun.file(
          join(project.root, "dist/manifest.json"),
        ).json();

        expect(manifest["index.css"]).toMatch(
          /static\/css\/index\.[\w-]+\.css$/,
        );
      } else {
        const development = start(project.root, ["dev"]);

        try {
          await ready(port, development);
          const response = await fetch(
            `http://127.0.0.1:${port}/static/js/index.js`,
          );

          expect(response.ok).toBe(true);
          expect(await response.text()).toContain("theme");
        } finally {
          await stop(development);
        }
      }

      for (const [file, className] of [
        ["plain.module.css", "plain"],
        ["theme.module.scss", "theme"],
        ["layout.module.sass", "layout"],
      ]) {
        const declaration = await readFile(
          join(project.root, "src", `${file}.d.ts`),
          "utf8",
        );

        expect(declaration).toContain(className);
        expect(declaration).toContain("string");
      }
    } finally {
      await project.close();
    }
  },
  45000,
);

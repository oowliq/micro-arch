import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateOutputAssets, validateOutputDirectory } from "../src/output";

test("output assets use portable relative paths and respect provider reservations", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-output-paths-"));
  try {
    expect(() =>
      validateOutputAssets(
        root,
        ["index.html", "static/js/app.js"],
        ["server"],
      ),
    ).not.toThrow();
    expect(() =>
      validateOutputAssets(root, ["server/app.js"], ["backend"]),
    ).not.toThrow();
    for (const name of [
      "../app.js",
      "/app.js",
      "C:/app.js",
      "C:app.js",
      "static\\app.js",
      "static/../app.js",
      "server./app.js",
      "server /app.js",
    ]) {
      expect(() => validateOutputAssets(root, [name])).toThrow(
        /Путь клиентского файла/,
      );
    }
    for (const name of ["server", "server/app.js", "SERVER/app.js"]) {
      expect(() => validateOutputAssets(root, [name], ["server"])).toThrow(
        /зарезервирован/,
      );
    }
    expect(() =>
      validateOutputAssets(root, ["backend"], ["backend/start.js"]),
    ).toThrow(/зарезервирован/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("output validation resolves directory aliases before checking ownership", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-output-alias-"));
  try {
    const output = join(root, "dist");
    await mkdir(output);
    await mkdir(join(root, "neighbor"));
    await mkdir(join(output, "server"));
    await symlink(join(root, "neighbor"), join(output, "external"), "junction");
    await symlink(join(output, "server"), join(output, "internal"), "junction");
    expect(() => validateOutputAssets(output, ["external/app.js"])).toThrow(
      /output.dir/,
    );
    expect(() =>
      validateOutputAssets(output, ["internal/app.js"], ["server"]),
    ).toThrow(/зарезервирован/);

    await mkdir(join(root, ".git"));
    await symlink(join(root, ".git"), join(root, "metadata"), "junction");
    expect(() => validateOutputDirectory(root, "metadata")).toThrow(
      /служебный каталог/,
    );
    for (const directory of ["node_modules/cache", ".hg", ".svn", ".GIT"]) {
      expect(() => validateOutputDirectory(root, directory)).toThrow(
        /служебный каталог/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

import { expect, test } from "bun:test";
import { join } from "node:path";
import { fixture, start } from "./support";

test("build, dev and types reject colliding containers before loading remotes", async () => {
  const project = await fixture(`export default {
    app: { scope: 'my-team', name: 'widgets' },
    federation: { remotes: [{ name: '@my_team/widgets', entry: 'http://127.0.0.1:9/mf-manifest.json' }] }
  };`);

  try {
    for (const command of ["build", "dev", "types"]) {
      const result = await start(project.root, [command], {
        CHEF_TYPES_DISABLED: "1",
      }).result();
      expect(result.code).not.toBe(0);
      expect(result.err).toContain("одинаковое имя контейнера my_team_widgets");
      expect(result.err).toContain("@my-team/widgets");
      expect(result.err).toContain("@my_team/widgets");
      expect(
        await Bun.file(join(project.root, "dist/index.html")).exists(),
      ).toBe(false);
    }
  } finally {
    await project.close();
  }
});

test("numeric scopes still build valid script containers after normalization", async () => {
  const project = await fixture(
    `export default {
    app: { scope: '123', name: 'my-app' },
    federation: { exposes: { './value': './src/index.ts' } }
  };`,
    "export const value = 42;",
  );

  try {
    const result = await start(project.root, ["build"], {
      CHEF_TYPES_DISABLED: "1",
    }).result();
    expect(result.code, result.err).toBe(0);
    const manifest = await Bun.file(
      join(project.root, "dist/mf-manifest.json"),
    ).json();
    expect(manifest.metaData.globalName).toBe("_123_my_app");
  } finally {
    await project.close();
  }
});

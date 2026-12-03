import { expect, test } from "bun:test";
import { fixture, start } from "./support";

for (const debug of [false, true]) {
  test(`server build reports missing imports with source locations (debug=${debug})`, async () => {
    const project = await fixture(
      `export default {
        app: {scope: 'test', name: 'server-diagnostics'}, federation: false,
        server: {options: {token: 'private-config-sentinel'}}
      };`,
      undefined,
      `import handler from './nonexistent-handler';
export default {configure(app) {return app.get('/api', handler);}};`,
    );
    try {
      const result = await start(project.root, [
        "build",
        ...(debug ? ["--debug"] : []),
      ]).result();
      expect(result.code).toBe(1);
      expect(result.out).not.toContain("Клиент и сервер собраны");
      expect(result.err).toContain(
        "Не удалось собрать production-сервер Elysia",
      );
      expect(result.err).toContain("./nonexistent-handler");
      expect(result.err).toContain("chef.server.config.ts:1:");
      expect(result.err).toContain(
        "import handler from './nonexistent-handler';",
      );
      expect(result.out + result.err).not.toContain("private-config-sentinel");
    } finally {
      await project.close();
    }
  }, 30000);
}

test("server build preserves native syntax diagnostics", async () => {
  const project = await fixture(
    "export default {app:{scope:'test',name:'syntax'},federation:false};",
    undefined,
    "export default {configure( {;",
  );
  try {
    const result = await start(project.root, ["build"]).result();
    expect(result.code).toBe(1);
    expect(result.err).toContain("chef.server.config.ts:1:");
    expect(result.err).toContain("export default {configure( {;");
    expect(result.err).toContain("Expected");
  } finally {
    await project.close();
  }
}, 30000);

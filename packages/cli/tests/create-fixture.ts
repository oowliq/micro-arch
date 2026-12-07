import { buffer } from "node:stream/consumers";
import { gzipSync } from "node:zlib";
import { pack } from "tar-stream";

export async function templateArchive(
  overrides: Record<string, string | Buffer> = {},
): Promise<Buffer> {
  const files = {
    "react/template.json": JSON.stringify({
      name: "React",
      variables: {
        scope: { message: "Scope", default: "demo" },
        description: { message: "Описание", default: "Пример" },
      },
    }),
    "react/files/package.json.hbs":
      '{ "name": {{json name}}, "version": "1.0.0", "description": {{json description}}\n}',
    "react/files/chef.config.ts.hbs":
      'export default {app:{scope:"{{scope}}",name:"{{name}}"}};',
    "react/files/public/logo.bin": Buffer.from([0, 128, 255]),
    "react/files/.gitignore": "node_modules/\n",
    ...overrides,
  };
  const archive = pack();
  const contents = buffer(archive);
  for (const [path, content] of Object.entries(files)) {
    archive.entry({ name: `templates-main-sha/${path}`, mode: 0o644 }, content);
  }
  archive.finalize();
  return gzipSync(await contents);
}

import { expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { buffer } from "node:stream/consumers";
import { pack, type Header } from "tar-stream";
import { unpackTemplates, type ArchiveFile } from "../src/create/archive";
import { readTemplates } from "../src/create/manifest";
import { renderTemplate } from "../src/create/render";
import { downloadTemplates } from "../src/create/repository";

const signal = new AbortController().signal;

function file(path: string, contents: string | Buffer): ArchiveFile {
  return { path, contents: Buffer.from(contents), mode: 0o644 };
}

function templateFiles(extra: ArchiveFile[] = []) {
  return [
    file(
      "react/template.json",
      JSON.stringify({
        name: "React",
        variables: { scope: { message: "Scope", default: "demo" } },
      }),
    ),
    file(
      "react/files/package.json.hbs",
      '{"name": {{json name}}, "description": {{json description}}\n}',
    ),
    file(
      "react/files/chef.config.ts.hbs",
      'export default { app: { scope: "{{scope}}", name: "{{name}}" } };',
    ),
    file("react/files/public/logo.bin", Buffer.from([0, 128, 255])),
    ...extra,
  ];
}

async function archive(
  entries: { header: Partial<Header> & { name: string }; contents?: string }[],
) {
  const stream = pack();
  const contents = buffer(stream);
  for (const entry of entries) {
    stream.entry(entry.header, entry.contents ?? "");
  }
  stream.finalize();
  return gzipSync(await contents);
}

test("renders strict HBS and JSON values while preserving binary files", () => {
  const [template] = readTemplates(templateFiles());
  const files = renderTemplate(template, {
    name: "demo",
    scope: "team",
    description: 'quotes " &\nnew line',
  });
  const packageFile = files.find((entry) => entry.path === "package.json");
  expect(JSON.parse(packageFile?.contents.toString() ?? "")).toEqual({
    name: "demo",
    description: 'quotes " &\nnew line',
  });
  expect(
    files.find((entry) => entry.path === "public/logo.bin")?.contents,
  ).toEqual(Buffer.from([0, 128, 255]));
  expect(() =>
    renderTemplate(template, { name: "demo", scope: "team" }),
  ).toThrow(/package.json.hbs/);
});

test("rejects output collisions and file-directory conflicts before writing", () => {
  for (const path of [
    "PACKAGE.json",
    "package.json/nested.txt",
    ".git/config",
    "con.txt",
    "bad.",
  ]) {
    const [template] = readTemplates(
      templateFiles([file(`react/files/${path}`, "x")]),
    );
    expect(() =>
      renderTemplate(template, {
        name: "demo",
        scope: "team",
        description: "",
      }),
    ).toThrow();
  }
});

test("rejects directory spelling that would produce different trees across platforms", () => {
  const [template] = readTemplates(
    templateFiles([
      file("react/files/Src/a.ts", "a"),
      file("react/files/src/b.ts", "b"),
    ]),
  );
  expect(() =>
    renderTemplate(template, { name: "demo", scope: "team", description: "" }),
  ).toThrow(/Коллизия/);
});

test("rejects invalid manifest and a project without its required files", () => {
  expect(() =>
    readTemplates([
      file(
        "react/template.json",
        '{"name":"React","variables":{"constructor":{"message":"x"}}}',
      ),
    ]),
  ).toThrow(/template.json/);
  const [template] = readTemplates([
    file("react/template.json", '{"name":"React"}'),
    file("react/files/readme.md", "hello"),
  ]);
  expect(() => renderTemplate(template, {})).toThrow(/package.json/);
});

test("unpacks a GitLab archive without its generated wrapper directory", async () => {
  const contents = await archive([
    { header: { name: "templates-main-abc/", type: "directory" } },
    {
      header: { name: "templates-main-abc/react/files/a.txt", mode: 0o755 },
      contents: "hello",
    },
  ]);
  expect(await unpackTemplates(contents, signal)).toEqual([
    { path: "react/files/a.txt", contents: Buffer.from("hello"), mode: 0o755 },
  ]);
});

test("limits compressed and expanded archives before collecting files", async () => {
  await expect(
    unpackTemplates(Buffer.alloc(50 * 1024 * 1024 + 1), signal),
  ).rejects.toThrow(/50 МиБ/);
  await expect(
    unpackTemplates(gzipSync(Buffer.alloc(101 * 1024 * 1024)), signal),
  ).rejects.toThrow(/100 МиБ/);
});

test("rejects traversal, Windows aliases, links, duplicate files and multiple archive roots", async () => {
  for (const header of [
    { name: "root/../escape" },
    { name: "/root/escape" },
    { name: "root/C:escape" },
    { name: "root/a\\b" },
    { name: "root/NUL.txt" },
    { name: "root/link", type: "symlink", linkname: "../../escape" },
    { name: "root/link", type: "link", linkname: "root/a.txt" },
  ] satisfies (Partial<Header> & { name: string })[]) {
    await expect(
      unpackTemplates(await archive([{ header }]), signal),
    ).rejects.toThrow();
  }
  for (const names of [
    ["root/a", "root/A"],
    ["root/a", "another/a"],
  ]) {
    await expect(
      unpackTemplates(
        await archive(names.map((name) => ({ header: { name } }))),
        signal,
      ),
    ).rejects.toThrow();
  }
  await expect(
    unpackTemplates(Buffer.from("invalid gzip"), signal),
  ).rejects.toThrow(/архив/);
});

test("GitLab request encodes project and ref, authenticates only in headers and refuses redirects", async () => {
  const contents = await archive([
    { header: { name: "root/readme.md" }, contents: "ok" },
  ]);
  const requests: { path: string; token: string | null }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push({
        path: `${url.pathname}${url.search}`,
        token: request.headers.get("PRIVATE-TOKEN"),
      });
      if (url.searchParams.get("sha") === "redirect") {
        return Response.redirect(`${url.origin}/leak`, 302);
      }
      if (url.searchParams.get("sha") === "denied") {
        return new Response("secret-token", { status: 403 });
      }
      return new Response(contents);
    },
  });
  try {
    const repository = `${server.url.origin}/group/sub/templates.git`;
    expect(
      await downloadTemplates(repository, "feature/a", "secret-token", signal),
    ).toHaveLength(1);
    expect(requests[0]).toEqual({
      path: "/api/v4/projects/group%2Fsub%2Ftemplates/repository/archive.tar.gz?sha=feature%2Fa",
      token: "secret-token",
    });
    await expect(
      downloadTemplates(repository, "redirect", "secret-token", signal),
    ).rejects.toThrow(/302/);
    await expect(
      downloadTemplates(repository, "denied", "secret-token", signal),
    ).rejects.toThrow(/403/);
    expect(requests).toHaveLength(3);
    await expect(
      downloadTemplates(
        "https://user:secret@gitlab.example.com/group/repo",
        undefined,
        "secret-token",
        signal,
      ),
    ).rejects.toThrow(/URL/);
  } finally {
    server.stop(true);
  }
});

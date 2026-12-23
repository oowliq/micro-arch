import { ChefError } from "@micro-chef/core";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadAppParams, loadAppParamsForCurrentProject } from "../src";

const repository = "https://gitlab.example.com/team/tools/app-params.git";
const originalFetch = globalThis.fetch;
const originalToken = process.env.GL_TOKEN;
const originalRepository = process.env.CHEF_APP_PARAMS_REPOSITORY;
const files = new Map<string, string | number>();
const requests: URL[] = [];
let branchStatus = 200;
const application = "_front/application.yml";

beforeEach(() => {
  process.env.GL_TOKEN = "test-token";
  process.env.CHEF_APP_PARAMS_REPOSITORY = repository;
  branchStatus = 200;
  files.clear();
  requests.length = 0;
  files.set(application, "port: 80");
  globalThis.fetch = Object.assign(
    async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = new URL(String(input));
      requests.push(url);
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("PRIVATE-TOKEN")).toBe(
        "test-token",
      );
      if (
        url.pathname.startsWith(
          "/api/v4/projects/team%2Ftools%2Fapp-params/repository/branches/",
        )
      ) {
        return new Response("{}", { status: branchStatus });
      }
      const prefix =
        "/api/v4/projects/team%2Ftools%2Fapp-params/repository/files/";
      expect(url.pathname.startsWith(prefix)).toBe(true);
      expect(url.pathname.endsWith("/raw")).toBe(true);
      const path = decodeURIComponent(url.pathname.slice(prefix.length, -4));
      const file = files.get(path) ?? 404;
      return typeof file === "number"
        ? new Response("private", { status: file })
        : new Response(file);
    },
    { preconnect: originalFetch.preconnect },
  );
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of Object.entries({
    GL_TOKEN: originalToken,
    CHEF_APP_PARAMS_REPOSITORY: originalRepository,
  })) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

test("по умолчанию нужен только application.yml из develop", async () => {
  expect(await loadAppParams()).toEqual({
    bff: {},
    front: {},
    other: { port: 80 },
    project: {},
  });
  expect(requests).toHaveLength(1);
  expect(requests[0].search).toBe("?ref=develop");
});

test("разделяет только верхний уровень, независимо объединяет обе пары", async () => {
  files.set(
    application,
    `
BFF_API_HOST: old
UI_SHELL: {port: 80}
ui_image: base
nested: {UI_ITEM: 1, items: [a, b]}
`,
  );
  files.set(
    "_front/application-demo.yml",
    `
BFF_API_HOST: new
UI_SHELL: {active: true}
nested: {items: [c]}
`,
  );
  files.set(
    "_front/site/site.yml",
    "flags: {one: true, two: true}\nUI_TITLE: test",
  );
  files.set("_front/site/site-demo.yml", "flags: {one: false, two: null}");
  process.env.CHEF_APP_PARAMS_REPOSITORY = "invalid";
  expect(
    await loadAppParams({
      repository,
      branch: "feature/a+b",
      project: "site",
      mode: "demo",
    }),
  ).toEqual({
    bff: { BFF_API_HOST: "new" },
    front: { UI_SHELL: { port: 80, active: true } },
    other: { ui_image: "base", nested: { UI_ITEM: 1, items: ["c"] } },
    project: { flags: { one: false, two: null }, UI_TITLE: "test" },
  });
  expect(requests).toHaveLength(5);
  expect(requests[0].pathname.endsWith("/branches/feature%2Fa%2Bb")).toBe(true);
  expect(
    requests
      .slice(1)
      .every((url) => url.searchParams.get("ref") === "feature/a+b"),
  ).toBe(true);
});

test("файл режима проекта работает без базового, корни могут быть произвольными", async () => {
  files.set(application, "[a, b]");
  files.set("_front/site/site-dev.yml", "false");
  expect(await loadAppParams({ project: "site", mode: "dev" })).toEqual({
    bff: {},
    front: {},
    other: ["a", "b"],
    project: false,
  });
});

test("опциональные 404 не затирают базовые значения", async () => {
  expect(await loadAppParams({ project: "site", mode: "dev" })).toEqual(
    await loadAppParams(),
  );
  files.set("_front/site/site.yml", "a: 1");
  expect(
    (await loadAppParams({ project: "site", mode: "dev" })).project,
  ).toEqual({ a: 1 });
});

test("ошибки чтения и разбора не маскируются", async () => {
  files.set("_front/application-dev.yml", 403);
  await expect(loadAppParams({ mode: "dev" })).rejects.toThrow("HTTP 403");
  files.set(application, 404);
  await expect(loadAppParams()).rejects.toThrow("HTTP 404");
  files.set(application, "private: [");
  await expect(loadAppParams()).rejects.toThrow(
    /^Не удалось разобрать YAML в _front\/application\.yml · ветка develop$/,
  );
});

test("некорректные пути и отсутствие GL_TOKEN отклоняются до запроса", async () => {
  await expect(loadAppParams({ project: "../site" })).rejects.toThrow(
    "project",
  );
  await expect(loadAppParams({ mode: "a\\b" })).rejects.toThrow("mode");
  await expect(
    loadAppParams({ repository: "http://example.org/a/b" }),
  ).rejects.toThrow("HTTPS");
  delete process.env.GL_TOKEN;
  await expect(loadAppParams()).rejects.toThrow("GL_TOKEN");
  expect(requests).toHaveLength(0);
});

test("сохраняет циклические YAML-ссылки при слиянии", async () => {
  files.set(application, "UI_SITE: &item {self: *item, name: site}");
  files.set(
    "_front/application-dev.yml",
    "UI_SITE: &item {self: *item, port: 80}",
  );
  const { front } = await loadAppParams({ mode: "dev" });
  expect(Reflect.get(front.UI_SITE as object, "self")).toBe(front.UI_SITE);
});

test("ошибка обязательного файла сообщает выбранную ветку без токена и тела ответа", async () => {
  files.delete(application);
  for (const status of [200, 404]) {
    branchStatus = status;
    const error = await loadAppParams({
      branch: "feature/site",
      mode: "production",
      project: "site",
    }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ChefError);
    expect(String(error)).toContain("_front/application.yml (HTTP 404)");
    expect(String(error)).toContain(
      status === 200
        ? "ветка feature/site"
        : "ветка develop (запрос ветки feature/site вернул HTTP 404)",
    );
    expect(String(error)).not.toContain("private");
    expect(String(error)).not.toContain("test-token");
  }
});

test("404 ветки переключает все файлы на develop", async () => {
  branchStatus = 404;
  await loadAppParams({ branch: "feature/demo", project: "site", mode: "dev" });
  expect(requests).toHaveLength(5);
  expect(requests.slice(1).every((url) => url.search === "?ref=develop")).toBe(
    true,
  );
});

test("нет перехода на develop при ошибке доступа или отсутствии application.yml", async () => {
  branchStatus = 403;
  await expect(loadAppParams({ branch: "demo" })).rejects.toThrow("HTTP 403");
  expect(requests).toHaveLength(1);
  branchStatus = 200;
  files.delete(application);
  await expect(loadAppParams({ branch: "demo" })).rejects.toThrow("HTTP 404");
  expect(requests).toHaveLength(3);
  expect(requests[2].search).toBe("?ref=demo");
});

test("ветка берётся из root, режим и имя проекта из контекста Chef", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef app params "));
  try {
    execFileSync("git", ["init", "-q", "--initial-branch=feature/site"], {
      cwd: root,
    });
    const context = {
      root,
      mode: "demo",
      app: { scope: "team", name: "site" },
    };
    files.set("_front/team-site/team-site.yml", "name: site");
    files.set("_front/team-site/team-site-demo.yml", "enabled: true");
    files.set("_front/application-demo.yml", "UI_SITE: demo");
    const result = await loadAppParamsForCurrentProject(context);
    expect(result.project).toEqual({ name: "site", enabled: true });
    expect(result.front).toEqual({ UI_SITE: "demo" });
    expect(requests[0].pathname.endsWith("/branches/feature%2Fsite")).toBe(
      true,
    );
    expect(
      requests
        .slice(1)
        .every((url) => url.searchParams.get("ref") === "feature/site"),
    ).toBe(true);
    const { app, ...transformContext } = context;
    expect(
      await loadAppParamsForCurrentProject({ app }, transformContext),
    ).toEqual(result);
    requests.length = 0;
    branchStatus = 404;
    await loadAppParamsForCurrentProject(context);
    expect(
      requests.slice(1).every((url) => url.search === "?ref=develop"),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("трансформеру нужны оба поля app до обращения к Git и GitLab", async () => {
  const context = { root: "", mode: "demo" };
  for (const app of [undefined, { scope: "team" }, { name: "site" }]) {
    await expect(
      loadAppParamsForCurrentProject({ app }, context),
    ).rejects.toThrow("app.scope и app.name");
  }
  expect(requests).toHaveLength(0);
});

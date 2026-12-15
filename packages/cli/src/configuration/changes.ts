import { isDeepStrictEqual } from "node:util";
import type { ChefConfigValues } from "./types";

// Compare validated settings only. Plugin state and callbacks are not cloneable.
export function snapshotConfig(
  config: ChefConfigValues,
): ChefConfigValues | undefined {
  try {
    const { plugins, rsbuild, ...settings } = config;
    return {
      ...structuredClone(settings),
      plugins: plugins?.map(
        ({ id, apiVersion, setup, requires, before, after }) => ({
          id,
          apiVersion,
          setup,
          requires: requires?.slice(),
          before: before?.slice(),
          after: after?.slice(),
        }),
      ),
      rsbuild: rsbuild && { configure: rsbuild.configure },
    };
  } catch {
    // A non-cloneable transformer result must not break an otherwise valid command.
    return undefined;
  }
}

// Only descend into closed schema sections. Dictionary keys can themselves be secrets.
const sections = new Set([
  "",
  "app",
  "dev",
  "server",
  "security",
  "output",
  "rsbuild",
  "federation",
]);

export function describeChanges(
  before: ChefConfigValues | undefined,
  after: ChefConfigValues | undefined,
): string {
  if (!before || !after) {
    return "сравнение недоступно";
  }

  const paths: string[] = [];

  function compare(path: string, previous: unknown, current: unknown) {
    if (Object.is(previous, current)) {
      return;
    }

    if (
      Array.isArray(previous) &&
      Array.isArray(current) &&
      (path === "backends" ||
        path === "federation.remotes" ||
        path === "plugins")
    ) {
      const length = Math.max(previous.length, current.length);
      for (let index = 0; index < length; index++) {
        compare(`${path}[${index}]`, previous[index], current[index]);
      }
      return;
    }

    if (
      previous &&
      current &&
      typeof previous === "object" &&
      typeof current === "object" &&
      (sections.has(path) ||
        /^(backends|federation\.remotes)\[\d+\]$/.test(path))
    ) {
      const keys = new Set([...Object.keys(previous), ...Object.keys(current)]);
      for (const key of keys) {
        compare(
          path ? `${path}.${key}` : key,
          Reflect.get(previous, key),
          Reflect.get(current, key),
        );
      }
      return;
    }

    if (!isDeepStrictEqual(previous, current)) {
      paths.push(path);
    }
  }

  compare("", before, after);
  return paths.length ? `изменены поля: ${paths.join(", ")}` : "без изменений";
}

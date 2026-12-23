import { createReader } from "./repository";

export interface LoadAppParamsOptions {
  repository?: string;
  branch?: string;
  mode?: string;
  project?: string;
}

type Params = Record<string, unknown>;

export interface AppParams {
  bff: Params;
  front: Params;
  other: unknown;
  project: unknown;
}

function isMapping(value: unknown): value is Params {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function merge(
  base: unknown,
  override: unknown,
  seen = new Map<Params, Map<Params, Params>>(),
): unknown {
  if (override === undefined) {
    return base === undefined ? {} : base;
  }
  if (!isMapping(base) || !isMapping(override)) {
    return override;
  }

  // YAML-псевдонимы могут ссылаться на родительский объект.
  const pairs = seen.get(base) ?? new Map<Params, Params>();
  const existing = pairs.get(override);
  if (existing) {
    return existing;
  }

  const result = { ...base, ...override };
  seen.set(base, pairs);
  pairs.set(override, result);
  for (const [key, value] of Object.entries(override)) {
    if (Object.hasOwn(base, key)) {
      result[key] = merge(base[key], value, seen);
    }
  }
  return result;
}

function group(
  application: unknown,
): Pick<AppParams, "bff" | "front" | "other"> {
  if (!isMapping(application)) {
    return { bff: {}, front: {}, other: application };
  }

  const entries = Object.entries(application);
  return {
    bff: Object.fromEntries(entries.filter(([key]) => key.startsWith("BFF_"))),
    front: Object.fromEntries(entries.filter(([key]) => key.startsWith("UI_"))),
    other: Object.fromEntries(
      entries.filter(
        ([key]) => !key.startsWith("BFF_") && !key.startsWith("UI_"),
      ),
    ),
  };
}

export async function loadAppParams({
  repository = process.env.CHEF_APP_PARAMS_REPOSITORY,
  branch = "develop",
  mode,
  project,
}: LoadAppParamsOptions = {}): Promise<AppParams> {
  if (!repository) {
    throw new Error("Задайте repository или CHEF_APP_PARAMS_REPOSITORY");
  }
  if (!branch.trim()) {
    throw new Error("Укажите непустую ветку branch");
  }
  for (const [name, value] of Object.entries({ mode, project })) {
    if (
      value !== undefined &&
      (!value.trim() || value === "." || value === ".." || /[/\\]/.test(value))
    ) {
      throw new Error(`Некорректное значение ${name}`);
    }
  }

  const read = await createReader(repository, branch);
  async function loadPair(prefix: string, required: boolean) {
    const [base, override] = await Promise.all([
      read(`${prefix}.yml`, required),
      mode && read(`${prefix}-${mode}.yml`),
    ]);
    return merge(base, override);
  }

  const [application, projectParams] = await Promise.all([
    loadPair("_front/application", true),
    project ? loadPair(`_front/${project}/${project}`, false) : {},
  ]);
  return { ...group(application), project: projectParams };
}

export interface CurrentProjectContext {
  root: string;
  mode: string;
  app: { scope: string; name: string };
  repository?: string;
}

export async function loadAppParamsForCurrentProject({
  root,
  mode,
  app,
  repository,
}: CurrentProjectContext): Promise<AppParams> {
  const { currentBranch } = await import("./current-branch");
  return loadAppParams({
    repository,
    branch: await currentBranch(root),
    mode,
    project: `${app.scope}-${app.name}`,
  });
}

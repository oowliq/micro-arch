import { basename, resolve } from "node:path";
import { input, select } from "@inquirer/prompts";
import { ChefError } from "@micro-chef/core";
import type { Template, TemplateVariable } from "./manifest";
import type { CreateOptions } from "./options";

const identityPattern = /^[a-z0-9][a-z0-9_-]*$/;

export async function chooseTemplate(
  templates: readonly Template[],
  id: string | undefined,
  interactive: boolean,
  signal: AbortSignal,
): Promise<Template> {
  if (id !== undefined) {
    const template = templates.find((candidate) => candidate.id === id);
    if (!template) {
      throw new ChefError(
        "Шаблон не найден в репозитории; проверьте --template",
      );
    }
    return template;
  }
  if (templates.length === 1) {
    return templates[0];
  }
  if (!interactive) {
    throw new ChefError(
      `Укажите --template. Доступны: ${templates.map((template) => template.id).join(", ")}`,
    );
  }
  return select(
    {
      message: "Выберите шаблон проекта",
      theme: {
        style: { keysHelpTip: () => "↑↓ — выбор · Enter — подтвердить" },
      },
      choices: templates.map((template) => ({
        name: `${template.manifest.name} (${template.id})`,
        description: template.manifest.description,
        value: template,
      })),
    },
    { signal },
  );
}

function suppliedVariables(
  options: CreateOptions,
  definitions: Record<string, TemplateVariable>,
): Map<string, string> {
  const supplied = new Map<string, string>();
  if (options.name !== undefined) {
    supplied.set("name", options.name);
  }
  if (options.scope !== undefined) {
    supplied.set("scope", options.scope);
  }
  for (const assignment of options.set) {
    const separator = assignment.indexOf("=");
    const key = assignment.slice(0, separator);
    if (separator <= 0 || !Object.hasOwn(definitions, key)) {
      throw new ChefError(
        "Параметр --set должен иметь вид ключ=значение с ключом из template.json",
      );
    }
    if (key === "name" || key === "scope") {
      throw new ChefError(`Для ${key} используйте --${key}, а не --set`);
    }
    if (supplied.has(key)) {
      throw new ChefError(`Переменная шаблона указана повторно: ${key}`);
    }
    supplied.set(key, assignment.slice(separator + 1));
  }
  return supplied;
}

function validateVariable(
  key: string,
  definition: TemplateVariable,
  value: string,
): string | true {
  if (definition.required && !value.trim()) {
    return "Укажите непустое значение";
  }
  if ((key === "name" || key === "scope") && !identityPattern.test(value)) {
    return "Используйте строчные латинские буквы, цифры, дефис или underscore; первый символ — буква или цифра";
  }
  return true;
}

export async function resolveVariables(
  template: Template,
  options: CreateOptions,
  interactive: boolean,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const definitions: Record<string, TemplateVariable> = {
    ...template.manifest.variables,
    name: {
      message: template.manifest.variables.name?.message ?? "Имя приложения",
      default:
        template.manifest.variables.name?.default ??
        basename(resolve(options.directory)),
      required: true,
    },
    scope: {
      message: template.manifest.variables.scope?.message ?? "Scope приложения",
      default: template.manifest.variables.scope?.default,
      required: true,
    },
  };
  const supplied = suppliedVariables(options, definitions);

  const variables: Record<string, string> = {};
  // Ask the application identity first, independently of manifest key order.
  const keys = [
    "name",
    "scope",
    ...Object.keys(definitions).filter(
      (key) => key !== "name" && key !== "scope",
    ),
  ];
  for (const key of keys) {
    signal.throwIfAborted();
    const definition = definitions[key];
    const validate = (value: string) =>
      validateVariable(key, definition, value);
    let value = supplied.get(key);
    if (value === undefined) {
      value = interactive
        ? await input(
            {
              message: definition.message,
              default: definition.default,
              validate,
            },
            { signal },
          )
        : (definition.default ?? "");
    }
    const validation = validate(value);
    if (validation !== true) {
      const option =
        key === "name" || key === "scope"
          ? `--${key}`
          : `--set ${key}=<значение>`;
      throw new ChefError(
        `Переменная ${key}: ${validation}. Задайте ${option}`,
      );
    }
    variables[key] = value;
  }
  return variables;
}

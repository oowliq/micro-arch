import Handlebars from "handlebars";
import { ChefError } from "@micro-chef/core";
import {
  assertPortablePath,
  portablePathKey,
  type ArchiveFile,
} from "./archive";
import type { Template } from "./manifest";

const handlebars = Handlebars.create();
handlebars.registerHelper("json", (value: unknown) => {
  if (typeof value !== "string") {
    throw new Error("Helper json ожидает строковую переменную");
  }
  return JSON.stringify(value);
});

export function renderTemplate(
  template: Template,
  variables: Record<string, string>,
): ArchiveFile[] {
  const files: ArchiveFile[] = [];
  const filePaths = new Set<string>();
  const directoryPaths = new Map<string, string>();

  for (const file of template.files) {
    const templated = file.path.endsWith(".hbs");
    const path = templated ? file.path.slice(0, -4) : file.path;
    assertPortablePath(path);
    const key = portablePathKey(path);
    const segments = key.split("/");
    if (
      segments.some(
        (segment) => segment === ".git" || segment === "node_modules",
      )
    ) {
      throw new ChefError("Шаблон не должен содержать .git или node_modules");
    }
    if (filePaths.has(key) || directoryPaths.has(key)) {
      throw new ChefError(`Коллизия файлов шаблона: ${path}`);
    }
    filePaths.add(key);
    const originalSegments = path.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      const directory = segments.slice(0, index).join("/");
      const originalDirectory = originalSegments.slice(0, index).join("/");
      if (filePaths.has(directory)) {
        throw new ChefError(`Коллизия файла и каталога шаблона: ${path}`);
      }
      const previousDirectory = directoryPaths.get(directory);
      if (
        previousDirectory !== undefined &&
        previousDirectory !== originalDirectory
      ) {
        throw new ChefError(`Коллизия имён каталогов шаблона: ${path}`);
      }
      directoryPaths.set(directory, originalDirectory);
    }

    let contents = file.contents;
    if (templated) {
      try {
        const render = handlebars.compile(contents.toString("utf8"), {
          strict: true,
          noEscape: true,
        });
        contents = Buffer.from(render(variables));
      } catch {
        throw new ChefError(
          `Не удалось обработать ${file.path}: проверьте HBS и переменные шаблона`,
        );
      }
    }
    files.push({ ...file, path, contents });
  }

  const packageFile = files.find((file) => file.path === "package.json");
  if (!packageFile) {
    throw new ChefError("Шаблон должен создавать package.json");
  }
  try {
    const manifest: unknown = JSON.parse(packageFile.contents.toString("utf8"));
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
      throw new Error();
    }
  } catch {
    throw new ChefError(
      "Шаблон создал невалидный package.json; используйте helper json для строк",
    );
  }
  if (!files.some((file) => file.path === "chef.config.ts")) {
    throw new ChefError("Шаблон должен создавать chef.config.ts");
  }
  return files;
}

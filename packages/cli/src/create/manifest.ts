import { z } from "zod";
import { ChefError } from "@micro-chef/core";
import type { ArchiveFile } from "./archive";

const variableSchema = z.strictObject({
  message: z.string().trim().min(1),
  default: z.string().optional(),
  required: z.boolean().default(true),
});
const variableNameSchema = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9_]*$/)
  .refine((name) => !["constructor", "prototype"].includes(name));
const manifestSchema = z.strictObject({
  name: z.string().trim().min(1),
  description: z.string().optional(),
  variables: z.record(variableNameSchema, variableSchema).default({}),
});

export type TemplateVariable = z.infer<typeof variableSchema>;
export interface Template {
  id: string;
  manifest: z.infer<typeof manifestSchema>;
  files: ArchiveFile[];
}

export function readTemplates(files: readonly ArchiveFile[]): Template[] {
  const templates: Template[] = [];
  for (const file of files) {
    const match = /^([^/]+)\/template\.json$/.exec(file.path);
    if (!match) {
      continue;
    }
    const id = match[1];
    try {
      const manifest = manifestSchema.parse(
        JSON.parse(file.contents.toString("utf8")),
      );
      const prefix = `${id}/files/`;
      templates.push({
        id,
        manifest,
        files: files
          .filter((entry) => entry.path.startsWith(prefix))
          .map((entry) => ({
            ...entry,
            path: entry.path.slice(prefix.length),
          })),
      });
    } catch {
      throw new ChefError(
        `Некорректный ${id}/template.json: проверьте название и описания переменных`,
      );
    }
  }
  if (templates.length === 0) {
    throw new ChefError(
      "В репозитории нет шаблонов: ожидается <шаблон>/template.json и <шаблон>/files/",
    );
  }
  return templates.sort((left, right) => left.id.localeCompare(right.id));
}

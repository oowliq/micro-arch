import { z } from "zod";
import type { ArchPlugin } from "@micro-arch/core";
import type { RsbuildOptions } from "@micro-arch/plugin-rsbuild";

const nonEmptyString = z.string().refine((value) => value.trim().length > 0, {
  error: "Значение не должно быть пустым или состоять из пробелов",
});

const sharedFilterSchema = z.strictObject({
  request: z.union([z.string(), z.instanceof(RegExp)]).optional(),
  version: z.string().optional(),
  fallbackVersion: z.string().optional(),
});

const sharedDependencySchema = z.strictObject({
  import: z.union([nonEmptyString, z.literal(false)]).optional(),
  singleton: z.boolean().optional(),
  eager: z.boolean().optional(),
  requiredVersion: z.union([nonEmptyString, z.literal(false)]).optional(),
  strictVersion: z.boolean().optional(),
  version: z.union([nonEmptyString, z.literal(false)]).optional(),
  shareKey: nonEmptyString.optional(),
  shareScope: z.union([nonEmptyString, z.array(nonEmptyString)]).optional(),
  shareStrategy: z.enum(["version-first", "loaded-first"]).optional(),
  request: z.string().optional(),
  layer: z.string().optional(),
  issuerLayer: z.string().optional(),
  include: sharedFilterSchema.optional(),
  exclude: sharedFilterSchema.optional(),
  allowNodeModulesSuffixMatch: z.boolean().optional(),
  treeShaking: z
    .union([
      z.boolean(),
      z.strictObject({
        usedExports: z.array(z.string()).optional(),
        mode: z.enum(["server-calc", "runtime-infer"]).optional(),
        filename: z.string().optional(),
      }),
    ])
    .optional(),
  packageName: nonEmptyString.optional(),
});

const sharedObjectSchema = z.record(
  nonEmptyString,
  z.union([nonEmptyString, sharedDependencySchema]),
);

export const federationSchema = z.strictObject({
  exposes: z.record(z.string().startsWith("./"), nonEmptyString).default({}),
  remotes: z.record(nonEmptyString, nonEmptyString).default({}),
  shared: z
    .union([
      z.array(z.union([nonEmptyString, sharedObjectSchema])),
      sharedObjectSchema,
    ])
    .default({}),
});

// Keep plugin instances intact. Core validates their metadata before setup;
// cloning or freezing plugin state here would change third-party plugin behavior.
const pluginSchema = z.custom<ArchPlugin>(
  (value) => typeof value === "object" && value !== null,
  { error: "Ожидался объект плагина Arch" },
);

const configureCallbackSchema = z.custom<
  NonNullable<RsbuildOptions["configure"]>
>((value) => typeof value === "function", {
  error: "Ожидалась функция настройки",
});

export const archConfigSchema = z.strictObject({
  app: z.strictObject({
    name: nonEmptyString.regex(
      /^[A-Za-z_$][\w$-]*$/,
      "Недопустимое имя приложения федерации",
    ),
    entry: nonEmptyString.default("./src/index.ts"),
  }),
  server: z
    .strictObject({
      port: z.number().int().min(1).max(65535).default(3000),
      host: nonEmptyString.default("localhost"),
    })
    .prefault({}),
  output: z
    .strictObject({
      dir: nonEmptyString.default("dist"),
      assetPrefix: nonEmptyString.default("auto"),
    })
    .prefault({}),
  federation: z.union([z.literal(false), federationSchema]).prefault({}),
  plugins: z.array(pluginSchema).optional(),
  rsbuild: z
    .strictObject({
      configure: configureCallbackSchema.optional(),
    })
    .prefault({}),
});

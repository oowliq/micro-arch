import { z } from "zod";
import { backendsSchema } from "@micro-arch/server";
import type { ServerOptions } from "@micro-arch/plugin-elysia";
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

const identitySegmentSchema = nonEmptyString.regex(
  /^[a-z0-9][a-z0-9_-]*$/,
  "Используйте строчные латинские буквы, цифры, дефис или underscore; первый символ — буква или цифра",
);
const remoteNameSchema = nonEmptyString.regex(
  /^@[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/,
  "Ожидалось имя микрофронта в формате @scope/name",
);
const remoteEntrySchema = nonEmptyString.refine(
  (entry) => {
    if (
      /[\\\s]/.test(entry) ||
      [...entry].some((character) => character.charCodeAt(0) < 32) ||
      entry.startsWith("//")
    ) {
      return false;
    }

    try {
      const url = new URL(entry, "https://arch.invalid");

      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash ||
        !url.pathname.endsWith(".json")
      ) {
        return false;
      }

      if (entry.startsWith("/")) {
        return url.pathname === entry.split("?")[0];
      }

      return /^https?:\/\//.test(entry);
    } catch {
      return false;
    }
  },
  {
    error:
      "Укажите путь от / или абсолютный HTTP(S) URL manifest с расширением .json, без учётных данных и фрагмента",
  },
);
const remotesSchema = z
  .array(
    z.union([
      remoteNameSchema,
      z.strictObject({ name: remoteNameSchema, entry: remoteEntrySchema }),
    ]),
  )
  .refine(
    (remotes) => {
      const names = remotes.map((remote) =>
        typeof remote === "string" ? remote : remote.name,
      );

      return new Set(names).size === names.length;
    },
    { error: "Имена подключаемых микрофронтов не должны повторяться" },
  );

export const federationSchema = z.strictObject({
  typesOrigin: nonEmptyString
    .refine(
      (value) => {
        try {
          const url = new URL(value);

          return (
            ["http:", "https:"].includes(url.protocol) &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash &&
            (value === url.origin || value === `${url.origin}/`)
          );
        } catch {
          return false;
        }
      },
      {
        error:
          "Укажите HTTP(S) origin без пути, учётных данных, query и fragment",
      },
    )
    .transform((value) => new URL(value).origin)
    .optional(),
  exposes: z.record(z.string().startsWith("./"), nonEmptyString).default({}),
  remotes: remotesSchema.default([]),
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

const basePathSchema = z
  .string()
  .refine(
    (value) =>
      value === "" ||
      value === "/" ||
      /^\/(?:[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)*\/?$/.test(
        value,
      ),
    {
      error:
        "Укажите путь от корня без query, fragment, пустых сегментов или переходов ..",
    },
  )
  .transform((value) => value.replace(/\/+$/, ""))
  .default("");

export const archConfigSchema = z.strictObject({
  basePath: basePathSchema,
  backends: backendsSchema,
  app: z.strictObject({
    scope: identitySegmentSchema,
    name: identitySegmentSchema,
    entry: nonEmptyString.default("./src/index.ts"),
  }),
  server: z
    .strictObject({
      port: z.number().int().min(1).max(65535).default(3000),
      host: nonEmptyString.default("localhost"),
      configure: z
        .custom<NonNullable<ServerOptions["configure"]>>(
          (value) => typeof value === "function",
          { error: "Ожидалась функция настройки Elysia" },
        )
        .optional(),
    })
    .prefault({}),
  output: z
    .strictObject({
      dir: nonEmptyString.default("dist"),
      assetPrefix: nonEmptyString.optional(),
    })
    .prefault({}),
  federation: z.union([z.literal(false), federationSchema]).prefault({}),
  plugins: z.array(pluginSchema).optional(),
  preset: z.array(pluginSchema).optional(),
  rsbuild: z
    .strictObject({
      configure: configureCallbackSchema.optional(),
    })
    .prefault({}),
});

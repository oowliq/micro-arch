import { z } from "zod";
import {
  backendsSchema,
  runtimeConfigSchema,
  serverOptionsSchema,
  cspSchema,
  serverHeadersSchema,
  responseHeadersSchema,
} from "@micro-chef/server";
import type { ChefPlugin } from "@micro-chef/core";
import type { RsbuildOptions } from "@micro-chef/plugin-rsbuild";
import type { ChefConfigTransformer } from "./types";

const attributesSchema = z.record(z.string(), z.string());
const serverProxySchema = z.strictObject({
  credentials: z.boolean().optional(),
});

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
      const url = new URL(entry, "https://chef.invalid");

      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash ||
        !url.pathname.endsWith(".json") ||
        decodeURIComponent(url.pathname).split("/").includes("__chef")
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
      "Укажите путь от / или абсолютный HTTP(S) URL manifest с расширением .json, без учётных данных и фрагмента; сегмент __chef зарезервирован",
  },
);
const remotesSchema = z
  .array(
    z.union([
      remoteNameSchema,
      z.strictObject({
        name: remoteNameSchema,
        entry: remoteEntrySchema,
        serverProxy: serverProxySchema.optional(),
        attributes: attributesSchema.optional(),
      }),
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

const federationOriginSchema = nonEmptyString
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
  .transform((value) => new URL(value).origin);

export const federationSchema = z.strictObject({
  devOrigin: federationOriginSchema.optional(),
  typesOrigin: federationOriginSchema.optional(),
  exposes: z.record(z.string().startsWith("./"), nonEmptyString).default({}),
  remotes: remotesSchema.default([]),
  runtimePlugins: z
    .array(
      z.union([
        nonEmptyString,
        z.tuple([nonEmptyString, z.record(z.string(), z.unknown())]),
      ]),
    )
    .default([]),
  shared: z
    .union([
      z.array(z.union([nonEmptyString, sharedObjectSchema])),
      sharedObjectSchema,
    ])
    .default({}),
});

// Keep plugin instances intact. Core validates their metadata before setup;
// cloning or freezing plugin state here would change third-party plugin behavior.
const pluginSchema = z.custom<ChefPlugin>(
  (value) => typeof value === "object" && value !== null,
  { error: "Ожидался объект плагина Chef" },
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

const publicUrlSchema = nonEmptyString.refine(
  (value) => {
    if (/[\\\s]/.test(value) || value.startsWith("//")) {
      return false;
    }
    try {
      const url = new URL(value, "https://chef.invalid");
      const path = value.startsWith("/")
        ? value
        : value.replace(/^https?:\/\/[^/]+/, "") || "/";
      return (
        (value.startsWith("/") || /^https?:\/\//.test(value)) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        basePathSchema.safeParse(path).success
      );
    } catch {
      return false;
    }
  },
  {
    error:
      "Укажите путь от / или HTTP(S) URL сервера без учётных данных, query, fragment и переходов ..",
  },
);

export const chefConfigSchema = z.strictObject({
  runtimeConfig: runtimeConfigSchema.optional(),
  security: z.strictObject({ csp: cspSchema.optional() }).prefault({}),
  basePath: basePathSchema.refine(
    (value) => !value.split("/").includes("__chef"),
    {
      error:
        "Сегмент __chef зарезервирован для внутренних маршрутов Micro Chef",
    },
  ),
  backends: backendsSchema,
  app: z.strictObject({
    scope: identitySegmentSchema,
    name: identitySegmentSchema,
    entry: nonEmptyString.default("./src/index.ts"),
    attributes: attributesSchema.optional(),
  }),
  server: z
    .strictObject({
      port: z.number().int().min(1).max(65535).default(3000),
      host: nonEmptyString.default("localhost"),
      publicUrl: publicUrlSchema.optional(),
      options: serverOptionsSchema.optional(),
      headers: serverHeadersSchema.optional(),
      modules: z.array(nonEmptyString).optional(),
    })
    .prefault({}),
  dev: z
    .strictObject({
      host: nonEmptyString.default("localhost"),
      port: z.number().int().min(1).max(65535).default(3000),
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
  rsbuild: z
    .strictObject({
      configure: configureCallbackSchema.optional(),
    })
    .prefault({}),
});

// Check the public shape before plugin setup; strings may still contain templates.
export const chefConfigValuesSchema = z.strictObject({
  ...chefConfigSchema.shape,
  dev: z
    .strictObject({
      host: z.string().optional(),
      port: z.number().optional(),
    })
    .optional(),
  security: z.strictObject({ csp: cspSchema.optional() }).optional(),
  basePath: z.string().optional(),
  app: z
    .strictObject({
      scope: z.string().optional(),
      name: z.string().optional(),
      entry: z.string().optional(),
      attributes: attributesSchema.optional(),
    })
    .optional(),
  backends: z
    .array(
      z.strictObject({
        from: z.string(),
        to: z.string(),
        headers: responseHeadersSchema.optional(),
        attributes: attributesSchema.optional(),
      }),
    )
    .optional(),
  server: z
    .strictObject({
      port: z.number().optional(),
      host: z.string().optional(),
      publicUrl: z.string().optional(),
      options: serverOptionsSchema.optional(),
      headers: serverHeadersSchema.optional(),
      modules: z.array(nonEmptyString).optional(),
    })
    .optional(),
  output: z
    .strictObject({
      dir: z.string().optional(),
      assetPrefix: z.string().optional(),
    })
    .optional(),
  federation: z
    .union([
      z.literal(false),
      z.strictObject({
        ...federationSchema.shape,
        devOrigin: z.string().optional(),
        typesOrigin: z.string().optional(),
        exposes: z.record(z.string(), z.string()).optional(),
        remotes: z
          .array(
            z.union([
              z.string(),
              z.strictObject({
                name: z.string(),
                entry: z.string(),
                serverProxy: serverProxySchema.optional(),
                attributes: attributesSchema.optional(),
              }),
            ]),
          )
          .optional(),
      }),
    ])
    .optional(),
});

const configTransformerSchema = z.custom<ChefConfigTransformer>(
  (value) => typeof value === "function",
  { error: "Ожидалась функция преобразования конфигурации" },
);

const configFragmentShape = {
  ...chefConfigValuesSchema.shape,
  configTransformers: z.array(configTransformerSchema).optional(),
};

// Inheritance links are checked iteratively by validateConfigInput.
export const chefPresetSchema = z.strictObject({
  ...configFragmentShape,
  extends: z.unknown().optional(),
});

export const chefConfigInputSchema = z.strictObject({
  ...configFragmentShape,
  preset: z.unknown().optional(),
});

export function createConfigDefaults() {
  return {
    ...chefConfigSchema.omit({ app: true }).parse({}),
    app: { entry: chefConfigSchema.shape.app.shape.entry.parse(undefined) },
  };
}

import { z } from "zod";

const sourceListSchema = z
  .array(
    z
      .string()
      .regex(
        /^[\x21-\x7e]+$/,
        "Источник CSP должен быть непустым ASCII-значением без пробелов",
      )
      .refine(
        (source) => !/[;,]/.test(source),
        "Источник CSP не должен содержать разделители директив или политик",
      ),
  )
  .refine(
    (sources) =>
      !sources.some((source) => source.toLowerCase() === "'none'") ||
      sources.length === 1,
    "Источник 'none' нельзя сочетать с другими источниками",
  )
  .readonly();

const directivesSchema = z.strictObject({
  defaultSrc: sourceListSchema.optional(),
  scriptSrc: sourceListSchema.optional(),
  scriptSrcElem: sourceListSchema.optional(),
  scriptSrcAttr: sourceListSchema.optional(),
  styleSrc: sourceListSchema.optional(),
  styleSrcElem: sourceListSchema.optional(),
  styleSrcAttr: sourceListSchema.optional(),
  imgSrc: sourceListSchema.optional(),
  fontSrc: sourceListSchema.optional(),
  connectSrc: sourceListSchema.optional(),
  mediaSrc: sourceListSchema.optional(),
  workerSrc: sourceListSchema.optional(),
  childSrc: sourceListSchema.optional(),
  frameSrc: sourceListSchema.optional(),
  objectSrc: sourceListSchema.optional(),
  baseUri: sourceListSchema.optional(),
  formAction: sourceListSchema.optional(),
  frameAncestors: sourceListSchema.optional(),
  upgradeInsecureRequests: z.boolean().optional(),
});

export const cspSchema = z.union([
  z.boolean(),
  z.strictObject({
    reportOnly: z.boolean().optional(),
    directives: directivesSchema.optional(),
  }),
]);

export type CspDirectives = z.infer<typeof directivesSchema>;
export type CspOptions = z.infer<typeof cspSchema>;

export interface SecurityOptions {
  csp?: CspOptions;
}

export interface CspHeader {
  name: "Content-Security-Policy" | "Content-Security-Policy-Report-Only";
  value: string;
}

const defaultDirectives: CspDirectives = {
  defaultSrc: ["'none'"],
  scriptSrc: ["'self'"],
  scriptSrcAttr: ["'none'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'"],
  fontSrc: ["'self'"],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"],
  workerSrc: ["'none'"],
  baseUri: ["'none'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
};

/** Serializes validated configuration; development exceptions never enter the build snapshot. */
export function createCspHeader(
  csp: CspOptions | undefined,
  development?: { websocketUrl?: string },
): CspHeader | undefined {
  if (!csp) {
    return undefined;
  }

  const options = csp === true ? {} : csp;
  const directives: CspDirectives = { ...defaultDirectives };

  if (development) {
    directives.styleSrc = ["'self'", "'unsafe-inline'"];
    if (development.websocketUrl) {
      directives.connectSrc = ["'self'", development.websocketUrl];
    }
  }

  for (const [name, sources] of Object.entries(options.directives ?? {})) {
    if (sources !== undefined) {
      Object.assign(directives, { [name]: sources });
    }
  }

  const serialized: string[] = [];

  for (const [name, sources] of Object.entries(directives)) {
    const directive = name.replace(
      /[A-Z]/g,
      (letter) => `-${letter.toLowerCase()}`,
    );

    if (typeof sources === "boolean") {
      if (sources) {
        serialized.push(directive);
      }
    } else if (sources !== undefined) {
      serialized.push(
        `${directive} ${sources.length ? sources.join(" ") : "'none'"}`,
      );
    }
  }

  return {
    name: options.reportOnly
      ? "Content-Security-Policy-Report-Only"
      : "Content-Security-Policy",
    value: serialized.join("; "),
  };
}

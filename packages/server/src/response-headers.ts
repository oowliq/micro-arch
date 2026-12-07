import { z } from "zod";

export type ServerHeaders = Readonly<
  Record<string, { readonly value: string | null; readonly inherit: boolean }>
>;

const headerNameSchema = z
  .string()
  .regex(
    /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/,
    "ожидалось корректное имя HTTP-заголовка",
  );
const headerValueSchema = z
  .string({ error: "ожидалась строка" })
  .regex(
    /^[\t\x20-\x7e\x80-\xff]*$/,
    "значение HTTP-заголовка не должно содержать переводы строк, управляющие символы или символы вне Latin-1",
  )
  .nullable();

const transportHeaders = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "content-length",
  "content-encoding",
  "content-range",
  "accept-ranges",
  "content-type",
]);

function validateHeaderOperations(
  headers: Record<string, string | null>,
  context: z.RefinementCtx,
  common = false,
): void {
  uniqueHeaderNames(headers, context);
  for (const [name, value] of Object.entries(headers)) {
    const normalized = name.toLowerCase();
    let message: string | undefined;
    if (transportHeaders.has(normalized)) {
      message =
        "транспортными заголовками управляет HTTP-обработчик; изменяйте сам ответ через chef.server.ts";
    } else if (normalized === "vary" && value === null) {
      message =
        "Vary нельзя удалять: он описывает выбор представления; можно добавить значения";
    } else if (normalized === "x-request-id" && value !== null) {
      message =
        "X-Request-ID создаётся для каждого запроса; допустимо только удаление через null";
    } else if (
      common &&
      ["etag", "last-modified"].includes(normalized) &&
      value !== null
    ) {
      message =
        "валидаторы общих ресурсов вычисляются по содержимому; допустимо только удаление через null";
    }
    if (message) {
      context.addIssue({ code: "custom", path: [name], message });
    }
  }
}

function uniqueHeaderNames(
  headers: Record<string, unknown>,
  context: z.RefinementCtx,
): void {
  const names = new Set<string>();

  for (const name of Object.keys(headers)) {
    const normalized = name.toLowerCase();
    if (names.has(normalized)) {
      context.addIssue({
        code: "custom",
        path: [name],
        message:
          "имена HTTP-заголовков не должны повторяться без учёта регистра",
      });
    }
    names.add(normalized);
  }
}

export const responseHeadersSchema = z
  .record(headerNameSchema, headerValueSchema)
  .superRefine((headers, context) =>
    validateHeaderOperations(headers, context),
  );

export const serverHeadersSchema = z
  .record(
    headerNameSchema,
    z.strictObject({
      value: headerValueSchema,
      inherit: z.boolean({
        error: "укажите true или false для наследования backend",
      }),
    }),
  )
  .superRefine((headers, context) =>
    validateHeaderOperations(
      Object.fromEntries(
        Object.entries(headers).map(([name, header]) => [name, header.value]),
      ),
      context,
      true,
    ),
  );

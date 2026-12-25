// biome-ignore lint/suspicious/noEmptyInterface: плагин env-types расширяет этот интерфейс в приложении.
export interface RuntimeConfigRegistry {}

export type RuntimeConfig = RuntimeConfigRegistry extends {
  config: infer Config;
}
  ? Readonly<Config>
  : Readonly<Record<string, string>>;

declare const __webpack_require__: {
  chefRuntimeConfig?: RuntimeConfig;
};

/** Read the startup snapshot owned by this compilation, including exposed remote modules. */
export function getRuntimeConfig(): RuntimeConfig {
  if (
    typeof __webpack_require__ === "undefined" ||
    __webpack_require__.chefRuntimeConfig === undefined
  ) {
    throw new Error(
      "Не задана runtime-конфигурация: объявите runtimeConfig в chef.config.ts и запускайте приложение через Chef",
    );
  }

  return __webpack_require__.chefRuntimeConfig;
}

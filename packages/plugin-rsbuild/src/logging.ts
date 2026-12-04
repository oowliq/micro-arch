import { Console } from "node:console";
import Table from "cli-table3";
import { Writable } from "node:stream";
import type { Rspack } from "@rsbuild/core";
import { format, stripVTControlCharacters } from "node:util";
import type { Logger } from "@micro-chef/core";
import {
  createLogger,
  type RsbuildConfig,
  type RsbuildInstance,
} from "@rsbuild/core";

const messages: Record<string, string> = {
  "build started...": "Сборка началась…",
  "watching for changes...": "Ожидание изменений…",
  "compiler created": "Компилятор создан",
  "initializing plugins": "Инициализация плагинов",
  "plugins initialized": "Плагины инициализированы",
  "creating compiler": "Создание компилятора",
  "registering default plugins": "Регистрация стандартных плагинов",
  "default plugins registered": "Стандартные плагины зарегистрированы",
  "create dev server": "Создание сервера разработки",
  "create dev server done": "Сервер разработки создан",
  "listen dev server": "Запуск сервера разработки",
  "listen dev server done": "Сервер разработки слушает подключения",
  "Failed to close dev server after startup error.":
    "Не удалось закрыть сервер после ошибки запуска.",
  "Failed to close preview server after startup error.":
    "Не удалось закрыть сервер предпросмотра после ошибки запуска.",
  "Rspack build failed.":
    "Сборка завершилась с ошибками. Подробности приведены выше.",
  "Build failed.": "Сборка завершилась с ошибками.",
};

const logPriorities = {
  silent: -1,
  error: 0,
  warn: 1,
  info: 2,
  log: 3,
  verbose: 4,
};

const messagePriorities = {
  error: 0,
  warn: 1,
  info: 2,
  success: 2,
  debug: 4,
};

export function localizeRsbuildMessage(message: string): string {
  const clean = stripVTControlCharacters(message).trim();

  if (messages[clean]) {
    return messages[clean];
  }

  if (/^(built in |build failed in )/.test(clean)) {
    return clean
      .replace(/^built in /, "Сборка завершена за ")
      .replace(/^build failed in /, "Сборка завершилась с ошибками за ")
      .replace(/(\d+(?:\.\d+)?)s(?=\s|$)/g, "$1 с");
  }

  if (/^Build (error|warning):/.test(clean)) {
    return clean
      .replace(/^Build error:/, "Ошибка сборки:")
      .replace(/^Build warning:/, "Предупреждение сборки:")
      .replace(/^File:/gm, "Файл:");
  }

  const translated = clean
    .replace(
      /^\[rsbuild:preview\] The output directory (.+) does not exist, please build the project before previewing\./,
      "Каталог сборки $1 не существует. Сначала выполните chef build.",
    )
    .replace(
      /^\[rsbuild:preview\] The output directory (.+) is empty, please build the project before previewing\./,
      "Каталог сборки $1 пуст. Сначала выполните chef build.",
    )
    .replace(/^building /, "Пересборка: ")
    .replace(/^applying (\w+) hook/, "Выполнение обработчика $1")
    .replace(/^applied (\w+) hook/, "Обработчик $1 выполнен")
    .replace(/^using Rspack v/, "Компилятор Rspack v")
    .replace(/^Port (\d+) is already in use/, "Порт $1 уже занят")
    .replace(/^Build failed\./, "Сборка завершилась с ошибками.")
    .replace(/^Module build failed/, "Ошибка компиляции модуля")
    .replace(/^Module not found/, "Модуль не найден");

  return translated === clean ? message.trim() : translated;
}

/** An instance-local adapter: no monkey-patching of global console or Rsbuild's singleton. */
export function createRsbuildLogger(logger: Logger) {
  const scoped = logger.child?.("Rsbuild") ?? logger;
  const nativeLogger = createLogger({ level: "verbose" });
  const write = (
    level: keyof typeof messagePriorities,
    message: unknown,
    ...args: unknown[]
  ) => {
    if (messagePriorities[level] > logPriorities[nativeLogger.level]) {
      return;
    }

    if (message === undefined && args.length === 0) {
      return;
    }

    const text = localizeRsbuildMessage(format(message, ...args));

    if (!text) {
      return;
    }

    if (level === "debug") {
      scoped.debug?.(text);
    } else if (level === "success") {
      (scoped.success ?? scoped.info).call(scoped, text);
    } else {
      scoped[level](text);
    }
  };

  nativeLogger.override({
    info: (message, ...args) => write("info", message, ...args),
    log: (message, ...args) => write("info", message, ...args),
    start: (message, ...args) => write("info", message, ...args),
    ready: (message, ...args) => write("success", message, ...args),
    success: (message, ...args) => write("success", message, ...args),
    warn: (message, ...args) => write("warn", message, ...args),
    error: (message, ...args) => write("error", message, ...args),
    debug: (message, ...args) => write("debug", message, ...args),
  });
  nativeLogger.greet = (message) => write("info", message);

  return nativeLogger;
}

/** Keep machine diagnostics intact; replace human-facing tables and server banners. */
export function configureLogging(
  config: RsbuildConfig,
  logger: Logger,
  onServerUrls?: (urls: string[]) => void,
): void {
  const nativeLogger = createRsbuildLogger(logger);

  config.customLogger = nativeLogger;
  config.dev = { ...config.dev, progressBar: false };
  config.performance = { ...config.performance, printFileSize: false };
  config.server = {
    ...config.server,

    printUrls({ urls }) {
      if (onServerUrls) {
        onServerUrls(urls);
        return;
      }
      for (const url of urls) {
        nativeLogger.info(`Адрес сервера: ${url}`);
      }
    },
  };
}

export function registerBuildSummary(rsbuild: RsbuildInstance): void {
  rsbuild.onAfterBuild(({ stats }) => {
    if (!stats || stats.hasErrors()) {
      return;
    }

    const json = stats.toJson({ all: false, assets: true, children: true });
    const environments = json.children?.length ? json.children : [json];

    for (const environment of environments) {
      const assets = environment.assets ?? [];

      if (!assets.length) {
        continue;
      }

      const nameWidth = Math.min(
        80,
        Math.max(...assets.map((asset) => Bun.stringWidth(asset.name))),
      );
      const table = new Table({
        chars: {
          top: "",
          "top-mid": "",
          "top-left": "",
          "top-right": "",
          bottom: "",
          "bottom-mid": "",
          "bottom-left": "",
          "bottom-right": "",
          left: "",
          "left-mid": "",
          mid: "",
          "mid-mid": "",
          right: "",
          "right-mid": "",
          middle: "  ",
        },
        style: { "padding-left": 0, "padding-right": 0, head: [], border: [] },
        colWidths: [nameWidth, null],
        colAligns: ["left", "right"],
      });

      for (const asset of assets) {
        table.push([asset.name, `${(asset.size / 1024).toFixed(2)} КБ`]);
      }

      const total = assets.reduce((size, asset) => size + asset.size, 0);

      rsbuild.logger.info(
        `Файлы сборки${environment.name ? ` (${environment.name})` : ""}:\n${table.toString()}\nВсего: ${(total / 1024).toFixed(2)} КБ`,
      );
    }
  });
}

/** Bridge Rspack's infrastructure console without touching the process-wide console. */
export function configureInfrastructureLogging(
  configs: Rspack.Configuration[],
  logger: Logger,
): void {
  const scoped = logger.child?.("Rspack") ?? logger;
  const output = (write: (message: string) => void) =>
    new Writable({
      write(chunk, _encoding, done) {
        write(localizeRsbuildMessage(String(chunk)));
        done();
      },
    });
  const infrastructureConsole = Object.assign(
    new Console({
      stdout: output((message) => scoped.info(message)),
      stderr: output((message) => scoped.error(message)),
      colorMode: false,
    }),
    {
      // Bun extends the console contract with write; keep it on the same reporter.
      write(...data: Parameters<typeof console.write>) {
        const message = format(...data);

        scoped.info(localizeRsbuildMessage(message));

        return Buffer.byteLength(message);
      },
    },
  );

  infrastructureConsole.warn = (...args) =>
    scoped.warn(localizeRsbuildMessage(format(...args)));
  infrastructureConsole.debug = (...args) =>
    scoped.debug?.(localizeRsbuildMessage(format(...args)));

  for (const config of configs) {
    config.infrastructureLogging = {
      ...config.infrastructureLogging,
      console: infrastructureConsole,
      colors: false,
      appendOnly: true,
    };
  }
}

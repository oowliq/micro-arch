export const deploymentMetaName = "chef-deployment-prefix";
export const mainMfeBasePathAttribute = "data-chef-main-mfe-base-path";
export const assetAttribute = "data-chef-asset";

// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject characters that browsers normalize before sending a URL.
const invalidPathCharacters = /[\\\u0000-\u001f\u007f]/;

export function normalizeDeploymentPrefix(prefix: string): string {
  const normalized = prefix.replace(/\/$/, "");

  if (normalized === "") {
    return "";
  }

  if (normalized.split("/").includes("__chef")) {
    throw new Error(
      "Сегмент __chef зарезервирован для внутренних маршрутов Micro Chef",
    );
  }

  if (
    !/^(?:\/[A-Za-z0-9_.-]+)+$/.test(normalized) ||
    normalized.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error("Некорректный префикс стенда Micro Chef");
  }

  return normalized;
}

/** The prefix is validated once at the runtime boundary; paths are logical, unprefixed URLs. */
export function prefixDeploymentPath(prefix: string, path: string): string {
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes(" ") ||
    invalidPathCharacters.test(path)
  ) {
    throw new Error("deploymentPath ожидает путь от корня стенда");
  }

  let pathname: string;

  try {
    pathname = decodeURIComponent(path.split(/[?#]/, 1)[0]);
  } catch {
    throw new Error("deploymentPath: некорректное кодирование пути");
  }

  if (
    invalidPathCharacters.test(pathname) ||
    pathname.startsWith("//") ||
    pathname.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error(
      "deploymentPath: путь не должен выходить за границы стенда",
    );
  }

  return `${prefix}${path}`;
}

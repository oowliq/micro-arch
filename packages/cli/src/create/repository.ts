import { ChefError } from "@micro-chef/core";
import {
  assertPortablePath,
  maximumArchiveBytes,
  unpackTemplates,
  type ArchiveFile,
} from "./archive";

const archiveDownloadTimeoutMs = 60_000;

function archiveUrl(repository: string, ref: string | undefined): URL {
  try {
    const url = new URL(repository);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }
    const project = decodeURIComponent(url.pathname)
      .replace(/^\//, "")
      .replace(/\/$/, "")
      .replace(/\.git$/, "");
    const segments = project.split("/");
    if (
      segments.length < 2 ||
      segments.some((segment) => !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(segment))
    ) {
      throw new Error();
    }
    const endpoint = new URL(
      `/api/v4/projects/${encodeURIComponent(project)}/repository/archive.tar.gz`,
      url.origin,
    );
    if (ref !== undefined) {
      if (!ref.trim()) {
        throw new Error();
      }
      endpoint.searchParams.set("sha", ref);
    }
    return endpoint;
  } catch {
    throw new ChefError(
      "Укажите HTTPS URL проекта GitLab без credentials, query или fragment; --ref не должен быть пустым",
    );
  }
}

export async function downloadTemplates(
  repository: string,
  ref: string | undefined,
  token: string,
  signal: AbortSignal,
  templatesPath = "",
): Promise<ArchiveFile[]> {
  const endpoint = archiveUrl(repository, ref);
  const path = templatesPath.replace(/\/$/, "");
  if (templatesPath) {
    try {
      assertPortablePath(path);
    } catch {
      throw new ChefError(
        "Укажите в --templates-path или CHEF_TEMPLATES_PATH относительный путь с разделителем / без сегментов . и ..",
      );
    }
    endpoint.searchParams.set("path", path);
  }
  if (!token.trim() || /[\r\n]/.test(token)) {
    throw new ChefError("Для доступа к шаблонам задайте GL_TOKEN в окружении");
  }
  const requestSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(archiveDownloadTimeoutMs),
  ]);
  try {
    const response = await fetch(endpoint, {
      headers: { "PRIVATE-TOKEN": token },
      redirect: "manual",
      signal: requestSignal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ChefError(
        `GitLab не отдал архив шаблонов (HTTP ${response.status}). Проверьте адрес, путь к шаблонам, ref и доступ GL_TOKEN к проекту`,
      );
    }
    if (!response.body) {
      throw new ChefError("GitLab вернул пустой архив шаблонов");
    }
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > maximumArchiveBytes) {
        throw new ChefError("Архив шаблонов превышает 50 МиБ");
      }
      chunks.push(chunk);
    }
    const files = await unpackTemplates(Buffer.concat(chunks), signal);
    // В архиве путь может сохраниться под общей обёрткой GitLab.
    const prefix = `${path}/`;
    if (
      path &&
      files.some(
        (file) =>
          file.path.startsWith(prefix) &&
          /^[^/]+\/template\.json$/.test(file.path.slice(prefix.length)),
      )
    ) {
      return files
        .filter((file) => file.path.startsWith(prefix))
        .map((file) => ({ ...file, path: file.path.slice(prefix.length) }));
    }
    return files;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ChefError) {
      throw error;
    }
    // Transport errors can include request details; never attach them to debug output.
    throw new ChefError(
      "Не удалось скачать шаблоны через GitLab API. Проверьте соединение и доступность сервера (таймаут 60 секунд)",
    );
  }
}

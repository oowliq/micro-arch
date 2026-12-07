import { gunzipSync } from "node:zlib";
import { buffer } from "node:stream/consumers";
import { extract } from "tar-stream";
import { ChefError } from "@micro-chef/core";

export interface ArchiveFile {
  path: string;
  contents: Buffer;
  mode: number;
}

export const maximumArchiveBytes = 50 * 1024 * 1024;
const maximumExpandedBytes = 100 * 1024 * 1024;
const maximumEntries = 10_000;

export function assertPortablePath(path: string): void {
  const segments = path.split("/");
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        /[<>:"\\|?*\p{Cc}]/u.test(segment) ||
        /[. ]$/.test(segment) ||
        /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(segment),
    )
  ) {
    throw new ChefError("Шаблон содержит небезопасный или непереносимый путь");
  }
}

export function portablePathKey(path: string): string {
  return path.normalize("NFC").toLowerCase();
}

/** Read entries into memory; archive paths never reach filesystem extraction APIs. */
export async function unpackTemplates(
  contents: Uint8Array,
  signal: AbortSignal,
): Promise<ArchiveFile[]> {
  signal.throwIfAborted();
  if (contents.byteLength > maximumArchiveBytes) {
    throw new ChefError("Архив шаблонов превышает 50 МиБ");
  }
  const archive = extract();
  const files: ArchiveFile[] = [];
  const paths = new Set<string>();
  let wrapper: string | undefined;
  let entries = 0;

  try {
    archive.end(
      gunzipSync(contents, { maxOutputLength: maximumExpandedBytes }),
    );
    for await (const entry of archive) {
      signal.throwIfAborted();
      entries += 1;
      if (entries > maximumEntries) {
        throw new ChefError("В архиве шаблонов больше 10000 записей");
      }
      const { header } = entry;
      const path =
        header.type === "directory"
          ? header.name.replace(/\/$/, "")
          : header.name;
      assertPortablePath(path);
      const [root, ...segments] = path.split("/");
      wrapper ??= root;
      if (root !== wrapper) {
        throw new ChefError(
          "В архиве GitLab должен быть один корневой каталог",
        );
      }
      if (header.type === "directory") {
        entry.resume();
        continue;
      }
      if (header.type !== "file" || segments.length === 0) {
        throw new ChefError(
          "Архив шаблонов должен содержать только обычные файлы и каталоги; ссылки запрещены",
        );
      }
      const relativePath = segments.join("/");
      const key = portablePathKey(relativePath);
      if (paths.has(key)) {
        throw new ChefError("В архиве шаблонов повторяются пути файлов");
      }
      paths.add(key);
      files.push({
        path: relativePath,
        contents: await buffer(entry),
        mode: (header.mode ?? 0o644) & 0o777,
      });
    }
    return files;
  } catch (error) {
    if (error instanceof ChefError || signal.aborted) {
      throw error;
    }
    throw new ChefError(
      "Не удалось прочитать архив шаблонов: повреждённый архив или превышен лимит 100 МиБ",
    );
  } finally {
    archive.destroy();
  }
}

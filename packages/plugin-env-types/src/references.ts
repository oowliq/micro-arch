const imageDeclaration =
  /\bdeclare\s+module\s+["']\*\.(?:png|svg|jpe?g|gif|webp|avif|ico|bmp|apng|tiff?|jfif|pjpeg|pjp|cur|jxl)["']/;
const imageTypePackages = new Set([
  "@micro-chef/cli/client",
  "@rsbuild/core/types",
  "vite/client",
]);
const directive = /^\/\/\/\s*<reference\s+(types|path)\s*=\s*["']([^"']+)["']/;

export function addReferences(source: string, files: readonly string[]) {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const content = source.slice(bom.length);
  const withoutBlocks = content.replace(/\/\*[\s\S]*?\*\//g, "");
  let hasImages = imageDeclaration.test(
    withoutBlocks.replace(/\/\/[^\r\n]*/g, ""),
  );
  const missing = new Set(files);

  // После первого объявления TypeScript считает директивы обычными комментариями.
  for (const line of withoutBlocks.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("//")) {
      break;
    }

    const match = directive.exec(trimmed);
    if (!match) {
      continue;
    }

    const [, kind, value] = match;
    if (kind === "types" && imageTypePackages.has(value)) {
      hasImages = true;
    }
    if (kind === "path") {
      missing.delete(value.replace(/^\.\//, ""));
    }
  }

  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const references = [];
  if (!hasImages) {
    references.push('/// <reference types="@micro-chef/cli/client" />');
  }
  for (const file of missing) {
    references.push(`/// <reference path="./${file}" />`);
  }

  return bom + [...references, content].join(newline);
}

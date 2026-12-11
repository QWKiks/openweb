import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const PACKAGE = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
export const VERSION = PACKAGE.version;

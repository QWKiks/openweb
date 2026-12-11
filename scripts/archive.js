import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { zipSync } from "fflate";

export const includeArchivePath = (path) => ![".DS_Store", ".bin", ".package-lock.json"].includes(basename(path));

export function archiveDirectory(root) {
  const files = {};
  function walk(directory, prefix = "") {
    for (const entry of readdirSync(directory).sort()) {
      const path = join(directory, entry);
      if (!includeArchivePath(path)) continue;
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) throw new Error(`Unexpected symlink in archive: ${path}`);
      const name = `${prefix}${entry}`;
      if (stat.isDirectory()) walk(path, `${name}/`);
      // ZIP stores local calendar fields, not UTC timestamps. Construct a fixed
      // local date so its bytes do not depend on the build machine's time zone.
      else files[name] = [readFileSync(path), { mtime: new Date(2000, 0, 1, 0, 0, 0), os: 3, attrs: 0o100644 << 16 }];
    }
  }
  walk(root);
  return zipSync(files, { level: 9 });
}

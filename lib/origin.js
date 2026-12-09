const EXTENSION_PROTOCOLS = new Set(["chrome-extension:", "moz-extension:"]);

export function isOriginAllowed(origin, role) {
  if (origin === undefined) return role === "controller";
  try {
    const parsed = new URL(origin);
    if (parsed.username || parsed.password) return false;
    return role === "extension" && EXTENSION_PROTOCOLS.has(parsed.protocol) && !!parsed.hostname;
  } catch {
    return false;
  }
}

const BLOCKED_PROTOCOLS = ["file:", "chrome:", "edge:", "data:", "javascript:", "vbscript:"];
const BLOCKED_NAMES = ["metadata.google.internal", "169.254.169.254.nip.io"];

function isInternalIPv4(host) {
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isInternalIPv6(host) {
  if (!host.startsWith("[")) return false;
  const ip = host.slice(1, -1);
  const mapped = ip.match(/^::ffff:([0-9a-f]+):([0-9a-f]+)$/);
  if (mapped) {
    const [hi, lo] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
    return isInternalIPv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return ip === "::" || ip === "::1" || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip);
}

export function blockedUrlReason(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return `invalid URL "${url}"`; }
  if (BLOCKED_PROTOCOLS.includes(parsed.protocol)) return `protocol "${parsed.protocol}" is not allowed`;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (BLOCKED_NAMES.includes(host)) return `host "${host}" is not allowed`;
  if (isInternalIPv4(host) || isInternalIPv6(host)) return "internal network addresses are not allowed";
  return null;
}

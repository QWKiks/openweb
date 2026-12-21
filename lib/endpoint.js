export const DEFAULT_WS_URL = "ws://127.0.0.1:10086/ws";

export function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

// Always connect to the parsed URL. A hostname prefix in a raw string can be
// userinfo, or part of an unrelated DNS name.
export function websocketURL(value) {
  const invalid = new Error("Use wss:// for remote OpenWeb servers or ws:// on loopback only.");
  if (typeof value !== "string" || !/^wss?:\/\/[^/]/i.test(value) || /[\s\\#]/.test(value)) throw invalid;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw invalid;
  }
  if (url.username || url.password || (url.protocol === "ws:" && !isLoopback(url.hostname))) throw invalid;
  return url.href;
}

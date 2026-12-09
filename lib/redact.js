const MASK = "[redacted]";
const MIN_SECRET_LENGTH = 6;
const PREVIEW_LENGTH = 16;
const JWT = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;

export function redactSecrets(target, secrets) {
  const known = [...new Set(secrets.filter((s) => typeof s === "string" && s.length >= MIN_SECRET_LENGTH))]
    .sort((a, b) => b.length - a.length);

  const clean = (text) => {
    let out = text.replace(JWT, MASK);
    for (const secret of known) {
      out = out.split(secret).join(MASK);
      if (secret.length > PREVIEW_LENGTH) {
        const head = secret.slice(0, PREVIEW_LENGTH).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        out = out.replace(new RegExp(`${head}[A-Za-z0-9+/=_.%-]*`, "g"), MASK);
      }
    }
    return out;
  };

  const walk = (node) => {
    if (typeof node === "string") return clean(node);
    if (node && typeof node === "object") {
      for (const key of Object.keys(node)) node[key] = walk(node[key]);
    }
    return node;
  };
  return walk(target);
}

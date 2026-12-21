// A mock may adjust presentation or application metadata. Keep browser policies
// intact, including duplicate policies which must all be enforced together.
const protectedHeader = /^(?:access-control-|content-security-policy|cross-origin-|permissions-policy|document-policy|origin-agent-cluster|strict-transport-security|public-key-pins|referrer-policy|feature-policy|reporting-endpoints|report-to|expect-ct|clear-site-data|set-cookie|x-(?:frame-options|content-type-options|xss-protection|permitted-cross-domain-policies|content-security-policy|webkit-csp)|sec-)/i;

export function assertMockHeader(name, value) {
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || typeof value !== "string" || /[\r\n\0]/.test(value)) {
    throw new Error("Invalid mock response header");
  }
  if (protectedHeader.test(name)) throw new Error("Cannot replace a protected response header");
}

export function mergeMockHeaders(original, changes) {
  for (const { name, value } of changes) assertMockHeader(name, value);
  return mergeHeaders(original, changes);
}

export function mergeHeaders(original, changes) {
  const names = new Set(changes.map(({ name }) => name.toLowerCase()));
  return [...original.filter(({ name }) => !names.has(name.toLowerCase())), ...changes];
}

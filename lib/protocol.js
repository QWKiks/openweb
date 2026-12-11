// Application and browser-store releases may arrive at different times.
// Only change this when the daemon/extension wire contract changes incompatibly.
export const PROTOCOL_VERSION = 1;

export function protocolError(peer = {}) {
  const version = peer?.protocolVersion ?? 1; // Existing OpenWeb releases use protocol 1.
  return version === PROTOCOL_VERSION ? null
    : `Incompatible OpenWeb protocol ${String(version)} (expected ${PROTOCOL_VERSION}). Update the MCP server, daemon and browser extension.`;
}

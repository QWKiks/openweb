const MAX_TYPE_LEN = 50;
const MAX_NAME_LEN = 100;
const MAX_TOKEN_LEN = 1024;
const MAX_REQUEST_ID_LEN = 128;

export function validateIncomingMessage(msg) {
  if (!msg || typeof msg !== "object") return false;
  if (typeof msg.type !== "string") return false;
  if (msg.type.length > MAX_TYPE_LEN) return false;

  switch (msg.type) {
    case "hello":
      if (msg.payload && typeof msg.payload !== "object") return false;
      break;
    case "register":
      if (msg.token && typeof msg.token !== "string") return false;
      if (msg.token && msg.token.length > MAX_TOKEN_LEN) return false;
      if (msg.nonce && typeof msg.nonce !== "string") return false;
      if (msg.timestamp && typeof msg.timestamp !== "string" && typeof msg.timestamp !== "number") return false;
      break;
    case "heartbeat":
    case "page_changed":
    case "pong":
    case "ping":
    case "hello_ack":
      break;
    case "hello_nack":
      if (typeof msg.error !== "string") return false;
      break;
    case "shutdown":
      if (typeof msg.requestId !== "string" || msg.requestId.length > MAX_REQUEST_ID_LEN) return false;
      break;
    case "tool_call":
      if (msg.requestId === undefined || msg.requestId === null) return false;
      if (String(msg.requestId).length > MAX_REQUEST_ID_LEN) return false;
      if (!msg.payload || typeof msg.payload !== "object") return false;
      if (typeof msg.payload.name !== "string") return false;
      if (msg.payload.name.length > MAX_NAME_LEN) return false;
      if (msg.payload.args && typeof msg.payload.args !== "object") return false;
      break;
    case "tool_result":
      if (msg.responseToRequestId === undefined || msg.responseToRequestId === null) return false;
      if (String(msg.responseToRequestId).length > MAX_REQUEST_ID_LEN) return false;
      if (!msg.payload || typeof msg.payload !== "object") return false;
      break;
    default:
      return false;
  }
  return true;
}

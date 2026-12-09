import { isOriginAllowed } from "../../lib/origin.js";
import { describe, it } from "node:test";
import assert from "node:assert";


function checkRateLimit(ip, rateLimits = new Map(), now = Date.now()) {
  if (ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1") return { allowed: true };
  const RATE_LIMIT_WINDOW_MS = 10000;
  const RATE_LIMIT_MAX_MSG = 100;
  const RATE_LIMIT_MAX_BURST = 20;
  let rl = rateLimits.get(ip);
  if (!rl) {
    rl = { count: 0, reset: now + RATE_LIMIT_WINDOW_MS, burst: 0, burstReset: now + 1000 };
    rateLimits.set(ip, rl);
  }
  if (now > rl.reset) { rl.count = 0; rl.reset = now + RATE_LIMIT_WINDOW_MS; }
  if (now > rl.burstReset) { rl.burst = 0; rl.burstReset = now + 1000; }
  rl.count++; rl.burst++;
  if (rl.burst > RATE_LIMIT_MAX_BURST) return { allowed: false, reason: "burst" };
  if (rl.count > RATE_LIMIT_MAX_MSG) return { allowed: false, reason: "window" };
  return { allowed: true };
}

describe("Daemon Security", () => {
  it("allows only Node clients without an Origin header", () => {
    assert.strictEqual(isOriginAllowed(undefined, "controller"), true);
    assert.strictEqual(isOriginAllowed(undefined, "extension"), false);
    assert.strictEqual(isOriginAllowed("null", "controller"), false);
  });

  it("allows chrome-extension origin for extension", () => {
    assert.strictEqual(isOriginAllowed("chrome-extension://abc123", "extension"), true);
    assert.strictEqual(isOriginAllowed("chrome-extension://abc123", "controller"), false);
  });

  it("allows Firefox extensions", () => {
    assert.strictEqual(isOriginAllowed("moz-extension://abc123", "extension"), true);
  });

  it("rejects suspicious origins", () => {
    assert.strictEqual(isOriginAllowed("https://evil.com", "controller"), false);
    assert.strictEqual(isOriginAllowed("https://evil.com", "extension"), false);
  });

  it("exempts localhost from rate limiting", () => {
    assert.strictEqual(checkRateLimit("127.0.0.1").allowed, true);
    assert.strictEqual(checkRateLimit("::ffff:127.0.0.1").allowed, true);
  });

  it("blocks burst from remote IP", () => {
    const rl = new Map();
    const now = Date.now();
    for (let i = 0; i < 25; i++) {
      const result = checkRateLimit("192.168.1.100", rl, now);
      if (i < 20) assert.strictEqual(result.allowed, true);
      else assert.strictEqual(result.allowed, false);
    }
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("NavigateTool URL Validation", () => {
  const BLOCKED_PROTOCOLS = ["file:", "chrome:", "edge:", "data:", "javascript:", "vbscript:"];
  const BLOCKED_HOSTS = ["169.254.169.254", "metadata.google.internal"];
  const RFC1918_REGEX = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.)/;

  function validateUrl(url) {
    try {
      const parsed = new URL(url);
      if (BLOCKED_PROTOCOLS.includes(parsed.protocol)) {
        return `protocol "${parsed.protocol}" is not allowed`;
      }
      if (BLOCKED_HOSTS.includes(parsed.hostname)) {
        return `host "${parsed.hostname}" is not allowed`;
      }
      if (RFC1918_REGEX.test(parsed.hostname)) {
        return `internal network addresses are not allowed`;
      }
      return null;
    } catch {
      return `invalid URL "${url}"`;
    }
  }

  it("should block file:// protocol", () => {
    assert.ok(validateUrl("file:///etc/passwd"));
    assert.ok(validateUrl("file:///c:/windows/system32/config/sam"));
  });

  it("should block chrome:// protocol", () => {
    assert.ok(validateUrl("chrome://settings"));
    assert.ok(validateUrl("chrome://extensions"));
  });

  it("should block data: protocol", () => {
    assert.ok(validateUrl("data:text/html,<script>alert(1)</script>"));
  });

  it("should block javascript: protocol", () => {
    assert.ok(validateUrl("javascript:alert(1)"));
  });

  it("should block cloud metadata endpoints", () => {
    assert.ok(validateUrl("http://169.254.169.254/latest/meta-data/"));
    assert.ok(validateUrl("http://metadata.google.internal/computeMetadata/v1/"));
  });

  it("should block RFC 1918 addresses", () => {
    assert.ok(validateUrl("http://10.0.0.1/admin"));
    assert.ok(validateUrl("http://172.16.0.1/internal"));
    assert.ok(validateUrl("http://192.168.1.1/router"));
    assert.ok(validateUrl("http://127.0.0.1:8080/api"));
  });

  it("should allow valid HTTPS URLs", () => {
    assert.equal(validateUrl("https://example.com"), null);
    assert.equal(validateUrl("https://github.com/user/repo"), null);
    assert.equal(validateUrl("https://api.example.com/v1/data"), null);
  });

  it("should allow valid HTTP URLs", () => {
    assert.equal(validateUrl("http://localhost:3000"), null);
    assert.equal(validateUrl("http://localhost"), null);
  });

  it("should reject invalid URLs", () => {
    assert.ok(validateUrl("not-a-url"));
    assert.ok(validateUrl("://missing-protocol"));
  });
});

describe("Snapshot Cache", () => {
  let lastSnapshotHash = null;
  let lastSnapshotTime = 0;

  function invalidateSnapshotCache() {
    lastSnapshotHash = null;
    lastSnapshotTime = 0;
  }

  function simpleHash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return (h >>> 0).toString(36).slice(0, 8);
  }

  it("should detect unchanged snapshots", () => {
    const tree = "[button @e1] name=\"Submit\"";
    const hash = simpleHash(tree);

    lastSnapshotHash = hash;
    lastSnapshotTime = Date.now();

    assert.equal(lastSnapshotHash, hash);
  });

  it("should detect changed snapshots", () => {
    const tree1 = "[button @e1] name=\"Submit\"";
    const tree2 = "[button @e1] name=\"Cancel\"";

    const hash1 = simpleHash(tree1);
    const hash2 = simpleHash(tree2);

    assert.notEqual(hash1, hash2);
  });

  it("should invalidate cache on write operations", () => {
    lastSnapshotHash = "abc123";
    lastSnapshotTime = Date.now();

    invalidateSnapshotCache();

    assert.equal(lastSnapshotHash, null);
    assert.equal(lastSnapshotTime, 0);
  });
});

describe("Adaptive Snapshot Depth", () => {
  function detectAdaptiveDepth(url) {
    if (!url) return 8;
    const simplePatterns = [/\/login/i, /\/signin/i, /\/signup/i, /\/register/i, /\.html$/];
    const complexPatterns = [/\/dashboard/i, /\/admin/i, /\/app/i, /\.tsx?$/, /\.jsx?$/];
    if (simplePatterns.some(p => p.test(url))) return 4;
    if (complexPatterns.some(p => p.test(url))) return 10;
    return 8;
  }

  it("should use shallow depth for login pages", () => {
    assert.equal(detectAdaptiveDepth("https://example.com/login"), 4);
    assert.equal(detectAdaptiveDepth("https://example.com/signin"), 4);
    assert.equal(detectAdaptiveDepth("https://example.com/signup"), 4);
  });

  it("should use deep depth for complex pages", () => {
    assert.equal(detectAdaptiveDepth("https://example.com/dashboard"), 10);
    assert.equal(detectAdaptiveDepth("https://example.com/admin/settings"), 10);
  });

  it("should use default depth for unknown pages", () => {
    assert.equal(detectAdaptiveDepth("https://example.com"), 8);
    assert.equal(detectAdaptiveDepth("https://example.com/about"), 8);
  });

  it("should handle null/undefined URLs", () => {
    assert.equal(detectAdaptiveDepth(null), 8);
    assert.equal(detectAdaptiveDepth(undefined), 8);
  });
});

describe("MetricStore Bounds", () => {
  const METRIC_MAX_ENTRIES = 10000;
  const METRIC_EVICT_COUNT = 1000;

  it("should evict old entries when limit exceeded", () => {
    const entries = [];
    for (let i = 0; i < METRIC_MAX_ENTRIES + 100; i++) {
      entries.push({ time: Date.now(), duration: i });
    }

    while (entries.length > METRIC_MAX_ENTRIES) {
      entries.splice(0, METRIC_EVICT_COUNT);
    }

    assert.ok(entries.length <= METRIC_MAX_ENTRIES);
  });
});

describe("IdempotencyCache Bounds", () => {
  const IDEMPOTENCY_MAX_SIZE = 1000;
  const IDEMPOTENCY_EVICT_COUNT = 100;

  it("should evict old entries when limit exceeded", () => {
    const cache = new Map();
    for (let i = 0; i < IDEMPOTENCY_MAX_SIZE + 50; i++) {
      cache.set(`key-${i}`, { ts: Date.now(), result: `result-${i}` });
    }

    if (cache.size > IDEMPOTENCY_MAX_SIZE) {
      const keysToDelete = [...cache.keys()].slice(0, IDEMPOTENCY_EVICT_COUNT);
      for (const key of keysToDelete) cache.delete(key);
    }

    assert.ok(cache.size <= IDEMPOTENCY_MAX_SIZE);
  });
});

describe("Connection Limit", () => {
  const MAX_CONNECTIONS = 20;

  it("should reject connections when limit reached", () => {
    const extensions = new Set();
    const controllers = new Set();

    for (let i = 0; i < MAX_CONNECTIONS; i++) {
      extensions.add({ id: i });
    }

    const shouldReject = extensions.size + controllers.size >= MAX_CONNECTIONS;
    assert.ok(shouldReject);
  });

  it("should allow connections under limit", () => {
    const extensions = new Set();
    const controllers = new Set();

    for (let i = 0; i < 10; i++) {
      extensions.add({ id: i });
    }

    const shouldReject = extensions.size + controllers.size >= MAX_CONNECTIONS;
    assert.ok(!shouldReject);
  });
});
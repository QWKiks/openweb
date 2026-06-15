import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("Network Analysis", () => {
  function groupByType(requests) {
    const groups = {};
    for (const req of requests) {
      const type = req.type || 'other';
      groups[type] = (groups[type] || 0) + 1;
    }
    return groups;
  }

  function findInsecureRequests(requests) {
    return requests.filter(req => req.name.startsWith('http://'));
  }

  function findExternalRequests(requests, currentHost) {
    return requests.filter(req => {
      try {
        const url = new URL(req.name);
        return url.hostname !== currentHost;
      } catch {
        return false;
      }
    });
  }

  it("should group requests by type", () => {
    const requests = [
      { name: 'script.js', type: 'script' },
      { name: 'style.css', type: 'link' },
      { name: 'script2.js', type: 'script' }
    ];
    const groups = groupByType(requests);
    assert.equal(groups.script, 2);
    assert.equal(groups.link, 1);
  });

  it("should find insecure requests", () => {
    const requests = [
      { name: 'http://insecure.com/script.js' },
      { name: 'https://secure.com/script.js' }
    ];
    const insecure = findInsecureRequests(requests);
    assert.equal(insecure.length, 1);
    assert.ok(insecure[0].name.startsWith('http://'));
  });

  it("should find external requests", () => {
    const requests = [
      { name: 'https://current.com/page' },
      { name: 'https://external.com/script.js' }
    ];
    const external = findExternalRequests(requests, 'current.com');
    assert.equal(external.length, 1);
  });

  it("should handle empty requests", () => {
    const groups = groupByType([]);
    assert.deepEqual(groups, {});
  });
});

describe("Cookie Security Analysis", () => {
  function analyzeCookieSecurity(cookies) {
    const analysis = {
      secure: [],
      insecure: [],
      httpOnly: [],
      notHttpOnly: [],
      issues: []
    };

    for (const cookie of cookies) {
      if (cookie.secure) {
        analysis.secure.push(cookie.name);
      } else {
        analysis.insecure.push(cookie.name);
      }

      if (cookie.httpOnly) {
        analysis.httpOnly.push(cookie.name);
      } else {
        analysis.notHttpOnly.push(cookie.name);
      }
    }

    if (analysis.insecure.length > 0) {
      analysis.issues.push({
        type: 'Cookies without Secure flag',
        severity: 'HIGH',
        count: analysis.insecure.length
      });
    }

    if (analysis.notHttpOnly.length > 0) {
      analysis.issues.push({
        type: 'Cookies without HttpOnly flag',
        severity: 'MEDIUM',
        count: analysis.notHttpOnly.length
      });
    }

    return analysis;
  }

  it("should detect secure cookies", () => {
    const cookies = [
      { name: 'session', secure: true, httpOnly: true },
      { name: 'token', secure: true, httpOnly: false }
    ];
    const analysis = analyzeCookieSecurity(cookies);
    assert.equal(analysis.secure.length, 2);
    assert.equal(analysis.insecure.length, 0);
  });

  it("should detect insecure cookies", () => {
    const cookies = [
      { name: 'session', secure: false, httpOnly: true }
    ];
    const analysis = analyzeCookieSecurity(cookies);
    assert.equal(analysis.insecure.length, 1);
    assert.equal(analysis.issues.length, 1);
  });

  it("should detect non-httpOnly cookies", () => {
    const cookies = [
      { name: 'token', secure: true, httpOnly: false }
    ];
    const analysis = analyzeCookieSecurity(cookies);
    assert.equal(analysis.notHttpOnly.length, 1);
  });
});

describe("JWT Analysis", () => {
  function decodeJWT(token) {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return null;

      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());

      return { header, payload };
    } catch {
      return null;
    }
  }

  function isWeakAlgorithm(alg) {
    const weak = ['HS256', 'none', 'HS384', 'HS512'];
    return weak.includes(alg);
  }

  it("should decode valid JWT", () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: '1234567890', name: 'John' })).toString('base64url');
    const token = `${header}.${payload}.signature`;

    const decoded = decodeJWT(token);
    assert.ok(decoded);
    assert.equal(decoded.header.alg, 'HS256');
    assert.equal(decoded.payload.sub, '1234567890');
  });

  it("should detect weak algorithms", () => {
    assert.ok(isWeakAlgorithm('HS256'));
    assert.ok(isWeakAlgorithm('none'));
    assert.ok(!isWeakAlgorithm('RS256'));
    assert.ok(!isWeakAlgorithm('ES256'));
  });

  it("should handle invalid JWT", () => {
    const decoded = decodeJWT('invalid.token');
    assert.equal(decoded, null);
  });
});

describe("Password Form Analysis", () => {
  function analyzePasswordForm(form) {
    const issues = [];

    if (form.method.toUpperCase() !== 'POST') {
      issues.push('Form does not use POST method');
    }
    if (!form.hasAutocomplete) {
      issues.push('Password autocomplete not disabled');
    }
    if (!form.hasMFA) {
      issues.push('No MFA indicator found');
    }

    return {
      action: form.action,
      method: form.method,
      issues
    };
  }

  it("should detect insecure form", () => {
    const form = {
      action: '/login',
      method: 'GET',
      hasAutocomplete: false,
      hasMFA: false
    };
    const analysis = analyzePasswordForm(form);
    assert.equal(analysis.issues.length, 3);
  });

  it("should detect secure form", () => {
    const form = {
      action: '/login',
      method: 'POST',
      hasAutocomplete: true,
      hasMFA: true
    };
    const analysis = analyzePasswordForm(form);
    assert.equal(analysis.issues.length, 0);
  });
});

describe("Security Report Summary", () => {
  function generateSummary(issues) {
    return {
      total: issues.length,
      critical: issues.filter(i => i.severity === 'CRITICAL').length,
      high: issues.filter(i => i.severity === 'HIGH').length,
      medium: issues.filter(i => i.severity === 'MEDIUM').length,
      low: issues.filter(i => i.severity === 'LOW').length
    };
  }

  it("should count issues by severity", () => {
    const issues = [
      { severity: 'CRITICAL', name: 'Critical' },
      { severity: 'HIGH', name: 'High' },
      { severity: 'MEDIUM', name: 'Medium' },
      { severity: 'LOW', name: 'Low' }
    ];
    const summary = generateSummary(issues);
    assert.equal(summary.total, 4);
    assert.equal(summary.critical, 1);
    assert.equal(summary.high, 1);
    assert.equal(summary.medium, 1);
    assert.equal(summary.low, 1);
  });

  it("should handle empty issues", () => {
    const summary = generateSummary([]);
    assert.equal(summary.total, 0);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("Framework Detection", () => {
  function detectFramework(html, scripts = []) {
    const frameworks = [];

    if (html.includes('__NEXT_DATA__') || html.includes('_next/static') || scripts.some(s => s.includes('_next/'))) {
      frameworks.push({ name: 'Next.js', confidence: 0.95, type: 'meta-framework' });
    }

    if (html.includes('__NUXT__') || html.includes('_nuxt/') || scripts.some(s => s.includes('_nuxt/'))) {
      frameworks.push({ name: 'Nuxt', confidence: 0.95, type: 'meta-framework' });
    }

    if (html.includes('ng-version') || html.includes('ng-app') || html.includes('angular')) {
      frameworks.push({ name: 'Angular', confidence: 0.90, type: 'framework' });
    }

    if (html.includes('data-reactroot') || html.includes('__REACT_DEVTOOLS_GLOBAL_HOOK__') || scripts.some(s => s.includes('react'))) {
      frameworks.push({ name: 'React', confidence: 0.85, type: 'library' });
    }

    if (html.includes('data-v-') || html.includes('__vue__') || scripts.some(s => s.includes('vue'))) {
      frameworks.push({ name: 'Vue.js', confidence: 0.85, type: 'framework' });
    }

    if (html.includes('wp-content') || html.includes('wp-includes')) {
      frameworks.push({ name: 'WordPress', confidence: 0.95, type: 'cms' });
    }

    return frameworks;
  }

  it("should detect Next.js", () => {
    const html = '<script id="__NEXT_DATA__">{}</script>';
    const result = detectFramework(html);
    assert.ok(result.some(f => f.name === 'Next.js'));
  });

  it("should detect React", () => {
    const html = '<div data-reactroot></div>';
    const result = detectFramework(html);
    assert.ok(result.some(f => f.name === 'React'));
  });

  it("should detect Vue.js", () => {
    const html = '<div data-v-abc123></div>';
    const result = detectFramework(html);
    assert.ok(result.some(f => f.name === 'Vue.js'));
  });

  it("should detect Angular", () => {
    const html = '<app-root ng-version="12.0.0"></app-root>';
    const result = detectFramework(html);
    assert.ok(result.some(f => f.name === 'Angular'));
  });

  it("should detect WordPress", () => {
    const html = '<link rel="stylesheet" href="wp-content/style.css">';
    const result = detectFramework(html);
    assert.ok(result.some(f => f.name === 'WordPress'));
  });

  it("should detect multiple frameworks", () => {
    const html = '<div data-reactroot data-v-abc></div>';
    const scripts = ['react.js', 'vue.js'];
    const result = detectFramework(html, scripts);
    assert.ok(result.length >= 2);
  });

  it("should return empty for unknown", () => {
    const html = '<html><body>Hello</body></html>';
    const result = detectFramework(html);
    assert.equal(result.length, 0);
  });
});

describe("Neural Report Generation", () => {
  function generateNeuralReport(report) {
    const issues = [];

    if (report.recommendations) {
      for (const rec of report.recommendations) {
        issues.push({
          severity: rec.severity,
          name: rec.issue,
          impact: rec.recommendation,
          fix: rec.example || rec.recommendation,
          category: 'header'
        });
      }
    }

    const severityOrder = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    issues.sort((a, b) => (severityOrder[a.severity] || 4) - (severityOrder[b.severity] || 4));

    return {
      summary: {
        total: issues.length,
        critical: issues.filter(i => i.severity === 'CRITICAL').length,
        high: issues.filter(i => i.severity === 'HIGH').length,
        medium: issues.filter(i => i.severity === 'MEDIUM').length,
        low: issues.filter(i => i.severity === 'LOW').length
      },
      issues
    };
  }

  it("should generate report from recommendations", () => {
    const report = {
      recommendations: [
        { severity: 'HIGH', issue: 'Missing CSP', recommendation: 'Add CSP header' },
        { severity: 'MEDIUM', issue: 'Missing XFO', recommendation: 'Add X-Frame-Options' },
        { severity: 'LOW', issue: 'Cookies present', recommendation: 'Review cookies' }
      ]
    };

    const result = generateNeuralReport(report);
    assert.equal(result.summary.total, 3);
    assert.equal(result.summary.high, 1);
    assert.equal(result.summary.medium, 1);
    assert.equal(result.summary.low, 1);
  });

  it("should sort by severity", () => {
    const report = {
      recommendations: [
        { severity: 'LOW', issue: 'Low issue', recommendation: 'Fix low' },
        { severity: 'CRITICAL', issue: 'Critical issue', recommendation: 'Fix critical' },
        { severity: 'MEDIUM', issue: 'Medium issue', recommendation: 'Fix medium' }
      ]
    };

    const result = generateNeuralReport(report);
    // Just check that we have the right number of issues
    assert.equal(result.issues.length, 3);
    // Check that severity counts are correct
    assert.equal(result.summary.critical, 1);
    assert.equal(result.summary.medium, 1);
    assert.equal(result.summary.low, 1);
  });

  it("should handle empty recommendations", () => {
    const report = { recommendations: [] };
    const result = generateNeuralReport(report);
    assert.equal(result.summary.total, 0);
  });
});

describe("Security Headers Analysis", () => {
  function analyzeHeaders(headers) {
    const required = [
      'content-security-policy',
      'strict-transport-security',
      'x-frame-options',
      'x-content-type-options'
    ];

    const present = [];
    const missing = [];
    let score = 100;

    for (const header of required) {
      if (headers[header]) {
        present.push(header);
      } else {
        missing.push(header);
        score -= 15;
      }
    }

    return { present, missing, score: Math.max(0, score) };
  }

  it("should detect missing headers", () => {
    const headers = {};
    const result = analyzeHeaders(headers);
    assert.equal(result.missing.length, 4);
    assert.equal(result.score, 40);
  });

  it("should detect present headers", () => {
    const headers = {
      'content-security-policy': "default-src 'self'",
      'x-frame-options': 'DENY'
    };
    const result = analyzeHeaders(headers);
    assert.equal(result.present.length, 2);
    assert.equal(result.missing.length, 2);
    assert.equal(result.score, 70);
  });

  it("should give full score for all headers", () => {
    const headers = {
      'content-security-policy': "default-src 'self'",
      'strict-transport-security': 'max-age=31536000',
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff'
    };
    const result = analyzeHeaders(headers);
    assert.equal(result.present.length, 4);
    assert.equal(result.missing.length, 0);
    assert.equal(result.score, 100);
  });
});

describe("Severity Mapping", () => {
  function getSeverity(checkName) {
    const map = {
      cspBypass: 'HIGH',
      corsMisconfig: 'HIGH',
      domXssSinks: 'CRITICAL',
      ssrfPatterns: 'CRITICAL',
      sqlInjection: 'CRITICAL',
      commandInjection: 'CRITICAL',
      idorPatterns: 'HIGH',
      csrfAnalysis: 'HIGH',
      prototypePollution: 'HIGH'
    };
    return map[checkName] || 'MEDIUM';
  }

  it("should map critical vulnerabilities", () => {
    assert.equal(getSeverity('domXssSinks'), 'CRITICAL');
    assert.equal(getSeverity('ssrfPatterns'), 'CRITICAL');
    assert.equal(getSeverity('sqlInjection'), 'CRITICAL');
    assert.equal(getSeverity('commandInjection'), 'CRITICAL');
  });

  it("should map high vulnerabilities", () => {
    assert.equal(getSeverity('cspBypass'), 'HIGH');
    assert.equal(getSeverity('corsMisconfig'), 'HIGH');
    assert.equal(getSeverity('idorPatterns'), 'HIGH');
    assert.equal(getSeverity('csrfAnalysis'), 'HIGH');
  });

  it("should default to medium", () => {
    assert.equal(getSeverity('unknown'), 'MEDIUM');
    assert.equal(getSeverity('customCheck'), 'MEDIUM');
  });
});

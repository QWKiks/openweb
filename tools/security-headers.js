import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class SecurityHeadersChecker {
  constructor() {
    this.requiredHeaders = [
      'content-security-policy',
      'strict-transport-security',
      'x-frame-options',
      'x-content-type-options',
      'x-xss-protection',
      'referrer-policy',
      'permissions-policy'
    ];

    this.recommendedHeaders = [
      'cross-origin-opener-policy',
      'cross-origin-resource-policy',
      'cross-origin-embedder-policy'
    ];
  }

  async checkHeaders() {
    const tab = await getActiveTab();
    await attach(tab.id);

    // Get response headers via CDP
    const result = await sendCommand("Network.getResponseHeaders", {
      requestId: await this.getLastRequestId()
    }).catch(() => ({ result: { headers: {} } }));

    const headers = result.headers || {};
    const lowerHeaders = {};
    for (const [key, value] of Object.entries(headers)) {
      lowerHeaders[key.toLowerCase()] = value;
    }

    return this.analyzeHeaders(lowerHeaders);
  }

  async getLastRequestId() {
    try {
      const result = await sendCommand("Network.enable");
      // Get the last request from performance entries
      const perfResult = await sendCommand("Runtime.evaluate", {
        expression: `(() => {
          const entries = performance.getEntriesByType('resource');
          const lastEntry = entries[entries.length - 1];
          return lastEntry ? lastEntry.name : null;
        })()`,
        returnByValue: true
      });
      return perfResult.result?.value;
    } catch {
      return null;
    }
  }

  analyzeHeaders(headers) {
    const analysis = {
      present: [],
      missing: [],
      weak: [],
      strong: [],
      issues: [],
      score: 100,
      details: {}
    };

    // Check required headers
    for (const header of this.requiredHeaders) {
      if (headers[header]) {
        analysis.present.push(header);
        analysis.details[header] = this.analyzeHeader(header, headers[header]);
        
        if (analysis.details[header].strength === 'weak') {
          analysis.weak.push(header);
          analysis.score -= 10;
        } else {
          analysis.strong.push(header);
        }
      } else {
        analysis.missing.push(header);
        analysis.score -= 15;
        analysis.issues.push({
          header,
          severity: this.getSeverityForHeader(header),
          issue: `Missing ${header}`,
          recommendation: this.getRecommendationForHeader(header)
        });
      }
    }

    // Check recommended headers
    for (const header of this.recommendedHeaders) {
      if (headers[header]) {
        analysis.present.push(header);
      }
    }

    // Check for dangerous headers
    if (headers['x-powered-by']) {
      analysis.issues.push({
        header: 'x-powered-by',
        severity: 'LOW',
        issue: 'Server technology disclosure',
        recommendation: 'Remove X-Powered-By header'
      });
      analysis.score -= 5;
    }

    if (headers['server']) {
      analysis.issues.push({
        header: 'server',
        severity: 'LOW',
        issue: 'Server version disclosure',
        recommendation: 'Remove or obscure Server header'
      });
      analysis.score -= 5;
    }

    analysis.score = Math.max(0, analysis.score);
    analysis.grade = this.getGrade(analysis.score);

    return analysis;
  }

  analyzeHeader(name, value) {
    const analysis = {
      name,
      value,
      strength: 'strong',
      issues: []
    };

    switch (name) {
      case 'content-security-policy':
        if (value.includes('unsafe-inline')) {
          analysis.strength = 'weak';
          analysis.issues.push('unsafe-inline allows inline scripts');
        }
        if (value.includes('unsafe-eval')) {
          analysis.strength = 'weak';
          analysis.issues.push('unsafe-eval allows eval()');
        }
        if (value.includes('*')) {
          analysis.strength = 'weak';
          analysis.issues.push('Wildcard source allows any origin');
        }
        break;

      case 'strict-transport-security':
        const maxAge = value.match(/max-age=(\d+)/);
        if (maxAge && parseInt(maxAge[1]) < 31536000) {
          analysis.strength = 'weak';
          analysis.issues.push('max-age should be at least 1 year');
        }
        break;

      case 'x-frame-options':
        if (value.toUpperCase() === 'SAMEORIGIN') {
          analysis.strength = 'weak';
          analysis.issues.push('SAMEORIGIN may be insufficient, consider DENY');
        }
        break;

      case 'x-xss-protection':
        if (value === '0') {
          analysis.strength = 'weak';
          analysis.issues.push('X-XSS-Protection is disabled');
        }
        break;
    }

    return analysis;
  }

  getSeverityForHeader(header) {
    const severityMap = {
      'content-security-policy': 'HIGH',
      'strict-transport-security': 'HIGH',
      'x-frame-options': 'MEDIUM',
      'x-content-type-options': 'MEDIUM',
      'x-xss-protection': 'MEDIUM',
      'referrer-policy': 'MEDIUM',
      'permissions-policy': 'LOW'
    };
    return severityMap[header] || 'LOW';
  }

  getRecommendationForHeader(header) {
    const recommendations = {
      'content-security-policy': "Add CSP: default-src 'self'; script-src 'self'",
      'strict-transport-security': 'Add HSTS: max-age=31536000; includeSubDomains; preload',
      'x-frame-options': 'Add X-Frame-Options: DENY',
      'x-content-type-options': 'Add X-Content-Type-Options: nosniff',
      'x-xss-protection': 'Add X-XSS-Protection: 1; mode=block',
      'referrer-policy': 'Add Referrer-Policy: strict-origin-when-cross-origin',
      'permissions-policy': 'Add Permissions-Policy: camera=(), microphone=()'
    };
    return recommendations[header] || `Add ${header} header`;
  }

  getGrade(score) {
    if (score >= 90) return 'A';
    if (score >= 80) return 'B';
    if (score >= 70) return 'C';
    if (score >= 60) return 'D';
    return 'F';
  }

  generateReport() {
    return this.checkHeaders().then(analysis => ({
      summary: {
        score: analysis.score,
        grade: analysis.grade,
        present: analysis.present.length,
        missing: analysis.missing.length,
        weak: analysis.weak.length
      },
      present: analysis.present,
      missing: analysis.missing,
      weak: analysis.weak,
      issues: analysis.issues,
      details: analysis.details,
      recommendations: analysis.issues.map(i => i.recommendation)
    }));
  }
}

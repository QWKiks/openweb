export class SecurityContextAnalyzer {
  constructor() {
    this.sanitizationPatterns = [
      'DOMPurify',
      'sanitize',
      'escape',
      'encode',
      'encodeURI',
      'encodeURIComponent',
      'xss',
      'htmlEscape',
      'stripTags',
      'purify'
    ];

    this.developmentIndicators = [
      'development',
      'dev',
      'debug',
      'test',
      'staging',
      'localhost',
      '127.0.0.1',
      '0.0.0.0',
      'DEBUG',
      'DEV'
    ];
  }

  analyzeContext(code, element) {
    return {
      hasSanitization: this.checkSanitization(code),
      isDevelopment: this.checkDevelopmentMode(code),
      isUserInput: this.checkUserInput(code),
      isTrustedSource: this.checkTrustedSource(code, element),
      riskLevel: this.calculateRiskLevel(code, element)
    };
  }

  checkSanitization(code) {
    const found = [];
    for (const pattern of this.sanitizationPatterns) {
      if (code.toLowerCase().includes(pattern.toLowerCase())) {
        found.push(pattern);
      }
    }
    return {
      sanitized: found.length > 0,
      methods: found
    };
  }

  checkDevelopmentMode(code) {
    const found = [];
    for (const indicator of this.developmentIndicators) {
      if (code.toLowerCase().includes(indicator.toLowerCase())) {
        found.push(indicator);
      }
    }
    return {
      isDev: found.length > 0,
      indicators: found
    };
  }

  checkUserInput(code) {
    const inputPatterns = [
      /input\.value/gi,
      /\.value\s*=/gi,
      /document\.getElementById/gi,
      /document\.querySelector/gi,
      /URLSearchParams/gi,
      /location\.search/gi,
      /location\.hash/gi,
      /window\.name/gi
    ];

    const found = [];
    for (const pattern of inputPatterns) {
      if (code.match(pattern)) {
        found.push(pattern.toString());
      }
    }

    return {
      hasUserInput: found.length > 0,
      sources: found
    };
  }

  checkTrustedSource(code, element) {
    const trustedPatterns = [
      /textContent/gi,
      /innerText/gi,
      /setAttribute/gi,
      /createElement/gi,
      /createTextNode/gi
    ];

    const found = [];
    for (const pattern of trustedPatterns) {
      if (code.match(pattern)) {
        found.push(pattern.toString());
      }
    }

    return {
      isTrusted: found.length > 0,
      methods: found
    };
  }

  calculateRiskLevel(code, element) {
    const context = this.analyzeContext(code, element);

    if (context.isDevelopment.isDev) {
      return 'LOW'; // Development code is less risky
    }

    if (context.hasSanitization.sanitized) {
      return 'LOW'; // Sanitized code is safer
    }

    if (context.isTrustedSource.isTrusted) {
      return 'MEDIUM'; // Trusted methods but no sanitization
    }

    if (context.isUserInput.hasUserInput) {
      return 'HIGH'; // User input without sanitization
    }

    return 'MEDIUM';
  }

  shouldAlert(vulnerability, context) {
    // Don't alert if:
    // 1. Code is sanitized
    if (context.hasSanitization.sanitized) {
      return false;
    }

    // 2. Code is in development mode
    if (context.isDevelopment.isDev) {
      return false;
    }

    // 3. Code uses trusted methods
    if (context.isTrustedSource.isTrusted && !context.isUserInput.hasUserInput) {
      return false;
    }

    // Alert if:
    // 1. User input is used without sanitization
    if (context.isUserInput.hasUserInput) {
      return true;
    }

    // 2. No sanitization detected
    if (!context.hasSanitization.sanitized) {
      return true;
    }

    return false;
  }

  generateContextReport(vulnerabilities, pageContext) {
    const analyzed = [];
    const falsePositives = [];
    const confirmed = [];

    for (const vuln of vulnerabilities) {
      const context = this.analyzeContext(vuln.code || '', vuln.element);
      const shouldAlert = this.shouldAlert(vuln, context);

      const analyzedVuln = {
        ...vuln,
        context,
        shouldAlert,
        confidence: shouldAlert ? 0.9 : 0.3
      };

      analyzed.push(analyzedVuln);

      if (shouldAlert) {
        confirmed.push(analyzedVuln);
      } else {
        falsePositives.push(analyzedVuln);
      }
    }

    return {
      summary: {
        total: vulnerabilities.length,
        confirmed: confirmed.length,
        falsePositives: falsePositives.length,
        accuracy: confirmed.length / Math.max(vulnerabilities.length, 1)
      },
      confirmed,
      falsePositives,
      pageContext: {
        framework: pageContext?.framework || 'unknown',
        isHTTPS: pageContext?.isHTTPS || false,
        hasCSP: pageContext?.hasCSP || false
      }
    };
  }
}

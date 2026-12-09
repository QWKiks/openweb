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
      'purify',
      'sanitize-html',
      'xss-filters',
      'bleach',
      'validator',
      'escapeHtml'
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
      'DEV',
      'NODE_ENV',
      'VITE_',
      'webpack',
      'hot reload',
      'react-devtools',
      'vue-devtools',
      'angular-devtools'
    ];

    this.frameworkSpecificRules = {
      react: {
        safePatterns: ['textContent', 'dangerouslySetInnerHTML with sanitization', 'React.createElement'],
        unsafePatterns: ['dangerouslySetInnerHTML without sanitization', 'eval in JSX'],
        indicators: ['react', 'React', '__REACT', 'data-reactroot']
      },
      vue: {
        safePatterns: ['v-text', '{{ }} interpolation', 'v-bind'],
        unsafePatterns: ['v-html without sanitization', 'eval in template'],
        indicators: ['vue', 'Vue', '__vue__', 'data-v-']
      },
      angular: {
        safePatterns: ['[textContent]', '[innerHTML] with DomSanitizer', 'bypassSecurityTrustHtml'],
        unsafePatterns: ['[innerHTML] without sanitization', 'eval in component'],
        indicators: ['angular', 'ng-', 'ng_', 'data-ng-']
      },
      nextjs: {
        safePatterns: ['getServerSideProps', 'getStaticProps', 'API routes'],
        unsafePatterns: ['__NEXT_DATA__ with sensitive data', 'API routes without auth'],
        indicators: ['__NEXT_DATA__', '_next/', 'next.js']
      },
      nuxt: {
        safePatterns: ['asyncData', 'fetch', 'plugins'],
        unsafePatterns: ['__NUXT__ with sensitive data', 'server middleware'],
        indicators: ['__NUXT__', '_nuxt/', 'nuxt']
      },
      wordpress: {
        safePatterns: ['wp_kses', 'esc_html', 'esc_attr', 'sanitize_text_field'],
        unsafePatterns: ['wp_kses without proper config', 'eval in theme'],
        indicators: ['wp-content', 'wp-includes', 'wordpress']
      },
      shopify: {
        safePatterns: ['Liquid escaping', 'Shopify-sanitized output'],
        unsafePatterns: ['raw filter usage', 'customer data exposure'],
        indicators: ['shopify', 'Shopify', 'myshopify.com']
      }
    };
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

  checkTrustedSource(code) {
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
    const context = {
      hasSanitization: this.checkSanitization(code),
      isDevelopment: this.checkDevelopmentMode(code),
      isUserInput: this.checkUserInput(code),
      isTrustedSource: this.checkTrustedSource(code, element),
    };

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
      const frameworkContext = this.analyzeFrameworkContext(vuln, pageContext);

      const analyzedVuln = {
        ...vuln,
        context,
        frameworkContext,
        shouldAlert: shouldAlert && !frameworkContext.isFrameworkSafe,
        confidence: this.calculateConfidence(context, frameworkContext),
        falsePositiveReason: this.getFalsePositiveReason(context, frameworkContext, shouldAlert)
      };

      analyzed.push(analyzedVuln);

      if (analyzedVuln.shouldAlert) {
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
        accuracy: confirmed.length / Math.max(vulnerabilities.length, 1),
        reductionRate: falsePositives.length / Math.max(vulnerabilities.length, 1)
      },
      confirmed,
      falsePositives,
      pageContext: {
        framework: pageContext?.framework || 'unknown',
        isHTTPS: pageContext?.isHTTPS || false,
        hasCSP: pageContext?.hasCSP || false,
        frameworkRules: this.getFrameworkRules(pageContext?.framework)
      }
    };
  }

  analyzeFrameworkContext(vulnerability, pageContext) {
    const framework = pageContext?.framework?.toLowerCase() || 'unknown';
    const rules = this.frameworkSpecificRules[framework] || {};

    const code = (vulnerability.code || '').toLowerCase();
    const element = (vulnerability.element || '').toLowerCase();

    // Check for framework-safe patterns
    const safePatterns = rules.safePatterns || [];
    const isFrameworkSafe = safePatterns.some(pattern => 
      code.includes(pattern.toLowerCase()) || element.includes(pattern.toLowerCase())
    );

    // Check for framework-unsafe patterns
    const unsafePatterns = rules.unsafePatterns || [];
    const isFrameworkUnsafe = unsafePatterns.some(pattern => 
      code.includes(pattern.toLowerCase()) || element.includes(pattern.toLowerCase())
    );

    // Check for framework indicators
    const indicators = rules.indicators || [];
    const isFrameworkDetected = indicators.some(indicator => 
      code.includes(indicator.toLowerCase()) || element.includes(indicator.toLowerCase())
    );

    return {
      framework,
      isFrameworkSafe,
      isFrameworkUnsafe,
      isFrameworkDetected,
      matchedSafePatterns: safePatterns.filter(p => code.includes(p.toLowerCase())),
      matchedUnsafePatterns: unsafePatterns.filter(p => code.includes(p.toLowerCase()))
    };
  }

  calculateConfidence(context, frameworkContext) {
    let confidence = 0.5;

    // Increase confidence if sanitized
    if (context.hasSanitization.sanitized) {
      confidence -= 0.3;
    }

    // Increase confidence if development mode
    if (context.isDevelopment.isDev) {
      confidence -= 0.4;
    }

    // Increase confidence if trusted source
    if (context.isTrustedSource.isTrusted) {
      confidence -= 0.2;
    }

    // Decrease confidence if user input
    if (context.isUserInput.hasUserInput) {
      confidence += 0.3;
    }

    // Framework-specific adjustments
    if (frameworkContext.isFrameworkSafe) {
      confidence -= 0.3;
    }

    if (frameworkContext.isFrameworkUnsafe) {
      confidence += 0.4;
    }

    // Clamp confidence between 0 and 1
    return Math.max(0, Math.min(1, confidence));
  }

  getFalsePositiveReason(context, frameworkContext, shouldAlert) {
    if (!shouldAlert) {
      if (context.hasSanitization.sanitized) {
        return 'Code is sanitized';
      }
      if (context.isDevelopment.isDev) {
        return 'Code is in development mode';
      }
      if (context.isTrustedSource.isTrusted && !context.isUserInput.hasUserInput) {
        return 'Uses trusted methods without user input';
      }
      if (frameworkContext.isFrameworkSafe) {
        return `Framework ${frameworkContext.framework} provides built-in protection`;
      }
    }
    return null;
  }

  getFrameworkRules(framework) {
    const rules = this.frameworkSpecificRules[framework?.toLowerCase()] || {};
    return {
      framework: framework || 'unknown',
      safePatterns: rules.safePatterns || [],
      unsafePatterns: rules.unsafePatterns || [],
      hasRules: Object.keys(rules).length > 0
    };
  }
}

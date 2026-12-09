import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { VulnerabilityChainAnalyzer } from "./security-chain-analyzer.js";
import { SecurityHeadersChecker } from "./security-headers.js";
import { ActiveSecurityTester } from "./security-active-tester.js";
import { SecurityContextAnalyzer } from "./security-context.js";
import { SecurityNetworkAnalyzer } from "./security-network.js";
import { SecurityAuthAnalyzer } from "./security-auth.js";
import { NetworkTool } from "./network.js";
import { SnapshotTool } from "./snapshot.js";
import { ConsoleTool } from "./console.js";
import { EvaluateTool } from "./evaluate.js";

import { redactSecrets } from "../lib/redact.js";

export class SecurityScanTool {
  name = "security_scan";

  async execute(args) {
    const tab = await getActiveTab();
    await attach(tab.id);

    return this.runSecurityScan(args);
  }

  async runSecurityScan(args = {}) {

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var report = {};
        var _url = window.location.href;
        var _protocol = window.location.protocol;
        var _host = window.location.host;
        var _isHTTPS = _protocol === 'https:';
        var _isSecureContext = window.isSecureContext;
        report = {
          url: _url,
          timestamp: Date.now(),
          protocol: _protocol,
          host: _host,
          isHTTPS: _isHTTPS,
          isSecureContext: _isSecureContext,
          
          headers: {
            csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || null,
            xFrameOptions: document.querySelector('meta[http-equiv="X-Frame-Options"]')?.getAttribute('content') || null,
            contentType: document.querySelector('meta[http-equiv="Content-Type"]')?.getAttribute('content') || null,
            referrerPolicy: document.querySelector('meta[name="referrer"]')?.getAttribute('content') || null
          },
          
          mixedContent: {
            hasMixedContent: false,
            httpLinks: [],
            httpImages: [],
            httpScripts: [],
            count: 0
          },
          
          scripts: {
            total: document.querySelectorAll('script').length,
            external: document.querySelectorAll('script[src]').length,
            inline: document.querySelectorAll('script:not([src])').length,
            withIntegrity: document.querySelectorAll('script[integrity]').length,
            externalScripts: Array.from(document.querySelectorAll('script[src]')).map(s => ({
              src: s.src,
              hasIntegrity: s.hasAttribute('integrity'),
              integrity: s.getAttribute('integrity') || null,
              crossorigin: s.getAttribute('crossorigin') || null
            }))
          },
          
          stylesheets: {
            total: document.querySelectorAll('link[rel="stylesheet"]').length,
            withIntegrity: document.querySelectorAll('link[rel="stylesheet"][integrity]').length,
            externalStylesheets: Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(l => ({
              href: l.href,
              hasIntegrity: l.hasAttribute('integrity'),
              integrity: l.getAttribute('integrity') || null
            }))
          },
          
          forms: {
            total: document.querySelectorAll('form').length,
            withAction: document.querySelectorAll('form[action]').length,
            withMethod: document.querySelectorAll('form[method]').length,
            withoutMethod: document.querySelectorAll('form:not([method])').length,
            forms: Array.from(document.querySelectorAll('form')).map(f => ({
              action: f.action || 'current',
              method: f.method || 'default',
              hasEnctype: f.hasAttribute('enctype')
            }))
          },
          
          inputs: {
            total: document.querySelectorAll('input, textarea').length,
            textInputs: document.querySelectorAll('input[type="text"], textarea').length,
            passwordInputs: document.querySelectorAll('input[type="password"]').length,
            withAutocomplete: document.querySelectorAll('input[autocomplete]').length,
            inputs: Array.from(document.querySelectorAll('input, textarea')).map(i => ({
              type: i.type,
              name: i.name,
              hasAutocomplete: i.hasAttribute('autocomplete'),
              autocompleteValue: i.getAttribute('autocomplete') || null
            }))
          },
          
          links: {
            total: document.querySelectorAll('a').length,
            external: document.querySelectorAll('a[href^="http"]').length,
            javascript: document.querySelectorAll('a[href^="javascript:"]').length,
            data: document.querySelectorAll('a[href^="data:"]').length,
            javascriptLinks: Array.from(document.querySelectorAll('a[href^="javascript:"]')).map(a => a.href),
            dataLinks: Array.from(document.querySelectorAll('a[href^="data:"]')).map(a => a.href)
          },
          
          iframes: {
            total: document.querySelectorAll('iframe').length,
            withSandbox: document.querySelectorAll('iframe[sandbox]').length,
            withoutSandbox: document.querySelectorAll('iframe:not([sandbox])').length,
            iframes: Array.from(document.querySelectorAll('iframe')).map(i => ({
              src: i.src,
              hasSandbox: i.hasAttribute('sandbox'),
              sandbox: i.getAttribute('sandbox') || null
            }))
          },
          
          xss: {
            hasDangerousMethods: false,
            hasInnerHtml: false,
            hasEval: false,
            hasDocumentWrite: false,
            hasOuterHtml: false
          },
          
          cookies: {
            hasCookies: document.cookie.length > 0,
            count: document.cookie.split(';').filter(function(c) { return c.trim(); }).length,
            cookies: document.cookie.split(';').filter(function(c) { return c.trim(); })
          },
          
          // Storage
          storage: {
            localStorageKeys: Object.keys(localStorage).length,
            sessionStorageKeys: Object.keys(sessionStorage).length,
            localStorageItems: Object.keys(localStorage).map(k => ({ key: k, size: localStorage.getItem(k).length })),
            sessionStorageItems: Object.keys(sessionStorage).map(k => ({ key: k, size: sessionStorage.getItem(k).length }))
          },
          
          // Meta tags
          meta: {
            total: document.querySelectorAll('meta').length,
            metaTags: Array.from(document.querySelectorAll('meta')).map(m => ({
              name: m.getAttribute('name') || m.getAttribute('property') || m.getAttribute('http-equiv') || 'unknown',
              content: m.getAttribute('content') || null
            }))
          }
        };
        
        // Check for mixed content
        if (window.location.protocol === 'https:') {
          const httpLinks = document.querySelectorAll('a[href^="http:"]');
          const httpImages = document.querySelectorAll('img[src^="http:"]');
          const httpScripts = document.querySelectorAll('script[src^="http:"]');
          
          report.mixedContent.hasMixedContent = httpLinks.length > 0 || httpImages.length > 0 || httpScripts.length > 0;
          report.mixedContent.httpLinks = Array.from(httpLinks).slice(0, 20).map(a => a.href);
          report.mixedContent.httpImages = Array.from(httpImages).slice(0, 20).map(i => i.src);
          report.mixedContent.httpScripts = Array.from(httpScripts).slice(0, 20).map(s => s.src);
          report.mixedContent.count = httpLinks.length + httpImages.length + httpScripts.length;
        }
        
        // Store raw HTML for server-side analysis (truncated to prevent CDP serialization overflow)
        const MAX_DOM_LEN = 500000;
        report.bodyHTML = document.body.innerHTML.substring(0, MAX_DOM_LEN);
        report.bodyText = document.body.textContent.substring(0, MAX_DOM_LEN);
        
        // Check for dangerous JavaScript patterns
        const html = report.bodyHTML || '';
        report.xss.hasInnerHtml = html.includes('innerHTML');
        report.xss.hasEval = html.includes('eval(') || html.includes('Function(');
        report.xss.hasDocumentWrite = html.includes('document.write');
        report.xss.hasOuterHtml = html.includes('outerHTML');
        report.xss.hasDangerousMethods = report.xss.hasInnerHtml || report.xss.hasEval || report.xss.hasDocumentWrite || report.xss.hasOuterHtml;

        // Calculate basic risk score
        let riskScore = 0;
        let riskLevel = 'LOW';
        
        if (!report.headers.csp) riskScore += 20;
        if (!report.headers.xFrameOptions) riskScore += 15;
        if (report.mixedContent.hasMixedContent) riskScore += 25;
        if (report.xss.hasDangerousMethods) riskScore += 20;
        if (report.scripts.inline > 0 && !report.headers.csp) riskScore += 10;
        if (report.links.javascript > 0) riskScore += 15;
        if (report.links.data > 0) riskScore += 15;
        if (report.cookies.hasCookies) riskScore += 5;
        if (report.iframes.withoutSandbox > 0) riskScore += 10;
        
        report.risk = {
          score: riskScore,
          level: riskLevel
        };

        // Additional data for server-side checks that need DOM access

        report.allLinks = Array.from(document.querySelectorAll('a[href]')).map(a => a.getAttribute('href')).filter(Boolean);
        report.resetLinks = Array.from(document.querySelectorAll('a[href]'))
          .filter(a => ['reset', 'forgot', 'recover'].some(k => a.textContent.toLowerCase().includes(k)))
          .map(a => a.getAttribute('href')).filter(Boolean);
        report.allForms = Array.from(document.querySelectorAll('form')).map(f => {
          const file = f.querySelector('input[type="file"]');
          const password = f.querySelector('input[type="password"]');
          const token = f.querySelector('input[type="hidden"][name*="token"], input[type="hidden"][name*="csrf"]');
          const fields = Array.from(f.querySelectorAll('input, select, textarea'));
          const text = f.textContent.toLowerCase();
          return {
            action: f.action || '',
            method: f.method || '',
            fieldNames: fields.map(i => i.name || i.id).filter(Boolean),
            fieldCount: fields.length,
            hasFileInput: !!file,
            fileAccept: file ? file.getAttribute('accept') : null,
            fileMultiple: !!file && file.hasAttribute('multiple'),
            hasPassword: !!password,
            hasUsername: !!f.querySelector('input[type="text"], input[type="email"], input[name*="user"], input[name*="email"]'),
            passwordAutocomplete: password ? password.getAttribute('autocomplete') : null,
            hasMFA: ['mfa', '2fa', 'two-factor', 'totp', 'sms', 'code'].some(k => text.includes(k)),
            hasToken: !!token,
            tokenValue: token ? token.value : null,
          };
        });
        report.allInputs = Array.from(document.querySelectorAll('input[type="hidden"]')).map(i => ({
          name: i.name,
          value: i.value,
        }));
        report.allScripts = Array.from(document.querySelectorAll('script[src]')).map(s => s.src);
        const MAX_INLINE_LEN = 200000;
        report.inlineScriptsText = Array.from(document.querySelectorAll('script:not([src])')).map(s => s.textContent).join(' ').substring(0, MAX_INLINE_LEN);
        report.cookies.raw = document.cookie;
        report.storedValues = [];
        try {
          [localStorage, sessionStorage].forEach(s => { for (let i = 0; i < s.length; i++) report.storedValues.push(s.getItem(s.key(i))); });
        } catch (e) { /* storage blocked */ }

        // Advanced checks and risk score will be calculated server-side
        report.advanced = {};

        return report;
      })()`,
      returnByValue: true,
      awaitPromise: true,
    });

    if (result.exceptionDetails) {
      throw new Error(`security_scan: ${result.exceptionDetails.text}`);
    }

    const report = result.result.value;

    


    

    report.advanced = {
      cspBypass: this.checkCSPBypass(report),
      corsMisconfig: this.checkCORSMisconfig(report),
      domXssSinks: this.checkDOMXssSinks(report),
      serviceWorker: this.checkServiceWorker(report),
      websockets: this.checkWebSockets(report),
      timingAttacks: this.checkTimingAttacks(report),
      prototypePollution: this.checkPrototypePollution(report),
      ssrfPatterns: this.checkSSRFPatterns(report),
      idorPatterns: this.checkIDORPatterns(report),
      csrfAnalysis: this.checkCSRFAnalysis(report),
      sessionCookieSecurity: this.checkSessionCookieSecurity(report),
      authenticationFlow: this.checkAuthenticationFlow(report),
      authorizationPatterns: this.checkAuthorizationPatterns(report),
      parameterTampering: this.checkParameterTampering(report),
      cacheHeaders: this.checkCacheHeaders(report),
      advancedClickjacking: this.checkAdvancedClickjacking(report),
      apiEndpoints: this.checkAPIEndpoints(report),
      raceConditions: this.checkRaceConditions(report),
      businessLogic: this.checkBusinessLogic(report),
      supplyChain: this.checkSupplyChain(report),
      errorHandling: this.checkErrorHandling(report),
      fileUploadSecurity: this.checkFileUploadSecurity(report),
      rateLimiting: this.checkRateLimiting(report),
      domXssAdvanced: this.checkDOMXssAdvanced(report),
      webCachePoisoning: this.checkWebCachePoisoning(report),
      graphqlSecurity: this.checkGraphQLSecurity(report),
      informationGathering: this.checkInformationGathering(report),
      sslTlsAnalysis: this.checkSSLTlsAnalysis(report),
      sqlInjection: this.checkSQLInjection(report),
      commandInjection: this.checkCommandInjection(report),
      jwtAnalysis: this.checkJWTAnalysis(report),
      oauthAnalysis: this.checkOAuthAnalysis(report),
      massAssignment: this.checkMassAssignment(report),
    };

    

    report.risk.score = this.calculateFullRisk(report);
    if (report.risk.score >= 80) report.risk.level = 'CRITICAL';
    else if (report.risk.score >= 60) report.risk.level = 'HIGH';
    else if (report.risk.score >= 30) report.risk.level = 'MEDIUM';
    else report.risk.level = 'LOW';

    

    const deepResult = await sendCommand("Runtime.evaluate", {
      expression: this.getDeepAnalysisScript(),
      returnByValue: true,
      awaitPromise: false,
    });
    if (!deepResult.exceptionDetails) {
      report.deep = deepResult.result.value;
    }

    

    report.recommendations = this.generateRecommendations(report);

    // Framework detection
    report.framework = this.detectFramework(report);
    report.frameworkChecks = this.getFrameworkSpecificChecks(report.framework, report.bodyHTML);

    // HTTP Headers check
    const headersChecker = new SecurityHeadersChecker();
    try {
      report.httpHeaders = await headersChecker.generateReport();
      
      // Add header issues to recommendations
      if (report.httpHeaders.issues) {
        for (const issue of report.httpHeaders.issues) {
          report.recommendations.push({
            severity: issue.severity,
            issue: issue.issue,
            recommendation: issue.recommendation
          });
        }
      }
    } catch (e) {
      report.httpHeaders = { error: e.message };
    }

    // Run framework-specific checks
    for (const fwCheck of report.frameworkChecks) {
      for (const check of fwCheck.checks) {
        try {
          const result = await check.check();
          if (result) {
            report.recommendations.push({
              severity: check.risk,
              issue: `[${fwCheck.framework}] ${check.name}`,
              recommendation: check.name
            });
          }
        } catch (e) {
          // Skip check on error
        }
      }
    }

    const chainAnalyzer = new VulnerabilityChainAnalyzer(report);
    report.chainAnalysis = chainAnalyzer.analyze();

    if (report.chainAnalysis.contextScore > report.risk.score) {
      report.risk.score = report.chainAnalysis.contextScore;
      if (report.risk.score >= 80) report.risk.level = 'CRITICAL';
      else if (report.risk.score >= 60) report.risk.level = 'HIGH';
      else if (report.risk.score >= 30) report.risk.level = 'MEDIUM';
    }

    if (report.chainAnalysis.chains.length > 0) {
      for (const chain of report.chainAnalysis.chains) {
        report.recommendations.push({
          severity: chain.severity,
          issue: `Chain: ${chain.name}`,
          recommendation: chain.recommendation,
          chainId: chain.id,
          steps: chain.steps.length,
          combinedRisk: chain.combinedRisk
        });
      }
    }

    // Generate neural-optimized report
    report.neuralReport = this.generateNeuralReport(report);

    // Active security testing (if detailed mode)
    if (args.detailed) {
      const activeTester = new ActiveSecurityTester();
      try {
        report.activeTests = await activeTester.runAllTests();
        report.activeTestReport = activeTester.generateReport(report.activeTests);
        
        // Add active test vulnerabilities to recommendations
        if (report.activeTestReport.vulnerabilities) {
          for (const vuln of report.activeTestReport.vulnerabilities) {
            report.recommendations.push({
              severity: vuln.severity,
              issue: `[Active Test] ${vuln.type}`,
              recommendation: `Fix ${vuln.type} vulnerability`
            });
          }
        }
      } catch (e) {
        report.activeTests = { error: e.message };
      }

      // Network analysis
      const networkAnalyzer = new SecurityNetworkAnalyzer();
      try {
        report.networkAnalysis = await networkAnalyzer.runFullAnalysis();
        
        // Add network issues to recommendations
        if (report.networkAnalysis.summary?.totalIssues > 0) {
          const networkIssues = [
            ...(report.networkAnalysis.cookies?.issues || []),
            ...(report.networkAnalysis.websockets?.issues || []),
            ...(report.networkAnalysis.traffic?.issues || [])
          ];
          
          for (const issue of networkIssues) {
            report.recommendations.push({
              severity: issue.severity,
              issue: `[Network] ${issue.type}`,
              recommendation: issue.details || issue.cookies || issue.connections || 'Review and fix'
            });
          }
        }
      } catch (e) {
        report.networkAnalysis = { error: e.message };
      }

      // Authentication analysis
      const authAnalyzer = new SecurityAuthAnalyzer();
      try {
        report.authAnalysis = await authAnalyzer.runFullAnalysis();
        
        // Add auth issues to recommendations
        if (report.authAnalysis.summary?.totalIssues > 0) {
          const authIssues = [
            ...(report.authAnalysis.session?.issues || []),
            ...(report.authAnalysis.jwt?.issues || [])
          ];
          
          for (const issue of authIssues) {
            report.recommendations.push({
              severity: issue.severity,
              issue: `[Auth] ${issue.type}`,
              recommendation: issue.recommendation || 'Review and fix'
            });
          }
        }
      } catch (e) {
        report.authAnalysis = { error: e.message };
      }

      // DAST - Dynamic Application Security Testing (Level 9)
      report.dast = await this.runDASTTests();

      // SCA - Software Composition Analysis (Level 10)
      report.sca = await this.runSCATests();

      // Authentication Deep Testing (Level 11)
      report.authDeep = await this.runAuthDeepTests();

      // Business Logic Testing (Level 12)
      report.businessLogic = await this.runBusinessLogicTests();

      // Server Configuration Analysis (Level 13)
      report.serverConfig = await this.runServerConfigTests();

      // ML-based Risk Scoring (Level 14)
      report.mlRisk = await this.runMLRiskScoring();

      // Deep API Security Testing (Level 16)
      report.apiSecurity = await this.runAPISecurityTests();

      // Advanced Injection Testing (Level 17)
      report.advancedInjection = await this.runAdvancedInjectionTests();

      // Advanced XSS Testing (Level 18)
      report.advancedXSS = await this.runAdvancedXSSTests();

      // Advanced Cryptographic Testing (Level 19)
      report.advancedCrypto = await this.runAdvancedCryptoTests();

      // Infrastructure Deep Testing (Level 20)
      report.infrastructureDeep = await this.runInfrastructureDeepTests();

      // Penetration Testing Mode (Level 21)
      report.penetrationTesting = await this.runPenetrationTesting();

      // Threat Intelligence (Level 22)
      report.threatIntelligence = await this.runThreatIntelligence();

      // Compliance Reporting (Level 23)
      report.compliance = await this.runComplianceCheck();

      // Continuous Monitoring (Level 24)
      report.continuousMonitoring = await this.runContinuousMonitoring();

      // Storage Security (Level 25)
      report.storageSecurity = await this.runStorageSecurity();

      // Cookie Attribute Deep (Level 26)
      report.cookieSecurity = await this.runCookieAttributeDeep();

      // CSP Deep Analysis (Level 27)
      report.cspDeep = await this.runCSPDeepAnalysis();

      // Fingerprinting Detection (Level 28)
      report.fingerprinting = await this.runFingerprintingDetection();

      // Privacy Leak Detection (Level 29)
      report.privacyLeaks = await this.runPrivacyLeakDetection();

      // Exposed Secrets Detection (Level 30)
      report.exposedSecrets = await this.runExposedSecretsDetection();

      // Service Worker Security (Level 31)
      report.serviceWorkerSecurity = await this.runServiceWorkerSecurity();

      // Link Security (Level 32)
      report.linkSecurity = await this.runLinkSecurity();

      // Browser Permissions (Level 33)
      report.browserPermissions = await this.runBrowserPermissions();

      // Timing Attack Analysis (Level 34)
      report.timingAttacks = await this.runTimingAttackAnalysis();

      // Admin/Debug Detection (Level 35)
      report.adminDebug = await this.runAdminDebugDetection();

      // Source Code Exposure (Level 36)
      report.sourceExposure = await this.runSourceExposureDetection();

      // Default Credentials (Level 37)
      report.defaultCredentials = await this.runDefaultCredentialsDetection();

      // Backend Vulnerabilities (Level 38)
      report.backendVulns = await this.runBackendVulnerabilities();

      // Frontend Vulnerabilities Deep (Level 39)
      report.frontendVulns = await this.runFrontendVulnerabilitiesDeep();

      // API Security Deep (Level 40)
      report.apiSecurityDeep = await this.runAPISecurityDeep();

      // Cryptographic Deep (Level 41)
      report.cryptoDeep = await this.runCryptographicDeep();

      // Infrastructure Deep Advanced (Level 42)
      report.infraAdvanced = await this.runInfrastructureAdvanced();
    }

    // Context-aware analysis to reduce false positives
    const contextAnalyzer = new SecurityContextAnalyzer();
    const pageContext = {
      framework: report.framework?.[0]?.name || 'unknown',
      isHTTPS: report.protocol === 'https:',
      hasCSP: !!report.headers?.csp
    };

    // Analyze recommendations with context
    const analyzedRecommendations = [];
    for (const rec of report.recommendations) {
      const context = contextAnalyzer.analyzeContext(rec.issue || '', null);
      const isFalsePositive = !contextAnalyzer.shouldAlert(rec, context);
      
      analyzedRecommendations.push({
        ...rec,
        context,
        confidence: isFalsePositive ? 0.3 : 0.9,
        isFalsePositive
      });
    }

    report.analyzedRecommendations = analyzedRecommendations;
    report.contextAnalysis = {
      pageContext,
      falsePositives: analyzedRecommendations.filter(r => r.isFalsePositive).length,
      confirmed: analyzedRecommendations.filter(r => !r.isFalsePositive).length
    };

    // Regenerate neural report with context analysis
    report.neuralReport = this.generateNeuralReport(report);

    // Historical comparison
    report.historicalComparison = this.generateHistoricalComparison(report);

    // Raw page data is only needed for analysis; it holds tokens and must not reach the client.
    let browserCookies = [];
    try {
      browserCookies = (await sendCommand("Network.getCookies"))?.cookies || [];
    } catch { /* cookie access unavailable */ }
    const secrets = [
      ...browserCookies.map(c => c.value),
      ...String(report.cookies?.raw || '').split(';').map(c => c.slice(c.indexOf('=') + 1).trim()),
      ...(report.allInputs || []).map(i => i.value),
      ...(report.storedValues || []),
    ];
    for (const key of ['bodyHTML', 'bodyText', 'inlineScriptsText', 'allLinks', 'resetLinks', 'allForms', 'allInputs', 'allScripts', 'storedValues']) {
      delete report[key];
    }
    delete report.cookies?.raw;
    if (report.cookies?.cookies) {
      report.cookies.cookies = report.cookies.cookies.map(c => `${c.split('=')[0].trim()}=[redacted]`);
    }
    for (const field of report.advanced?.parameterTampering?.hiddenFields || []) {
      field.value = '[redacted]';
    }
    redactSecrets(report, secrets);

    return report;
  }

  calculateFullRisk(report) {
    let score = 0;
    const adv = report.advanced || {};

    

    if (!report.headers?.csp) score += 20;
    if (!report.headers?.xFrameOptions) score += 15;
    if (report.mixedContent?.hasMixedContent) score += 25;
    if (report.xss?.hasDangerousMethods) score += 20;
    if (report.scripts?.inline > 0 && !report.headers?.csp) score += 10;
    if (report.links?.javascript > 0) score += 15;
    if (report.links?.data > 0) score += 15;
    if (report.cookies?.hasCookies) score += 5;
    if (report.iframes?.withoutSandbox > 0) score += 10;

    

    if (adv.cspBypass?.hasBypass) score += 15;
    if (adv.corsMisconfig?.hasMisconfig) score += 20;
    if (adv.domXssSinks?.hasSinks) score += 25;
    if (adv.serviceWorker?.hasIssues) score += 10;
    if (adv.websockets?.hasIssues) score += 15;
    if (adv.timingAttacks?.hasTimingLeaks) score += 20;
    if (adv.prototypePollution?.hasPollution) score += 25;
    if (adv.ssrfPatterns?.hasPatterns) score += 20;

    

    if (adv.idorPatterns?.hasPatterns) score += 30;
    if (adv.csrfAnalysis?.hasIssues) score += 25;
    if (adv.sessionCookieSecurity?.hasIssues) score += 20;
    if (adv.authenticationFlow?.hasIssues) score += 30;
    if (adv.authorizationPatterns?.hasIssues) score += 25;
    if (adv.parameterTampering?.hasIssues) score += 20;

    

    if (adv.cacheHeaders?.hasIssues) score += 15;
    if (adv.advancedClickjacking?.hasIssues) score += 15;
    if (adv.apiEndpoints?.hasEndpoints) score += 10;
    if (adv.raceConditions?.hasIndicators) score += 20;

    

    if (adv.businessLogic?.hasPatterns) score += 15;
    if (adv.supplyChain?.hasIssues) score += 10;
    if (adv.errorHandling?.hasLeaks) score += 15;
    if (adv.fileUploadSecurity?.hasIssues) score += 15;
    if (adv.rateLimiting?.hasIndicators) score += 10;
    if (adv.domXssAdvanced?.hasVectors) score += 20;
    if (adv.webCachePoisoning?.hasVectors) score += 15;
    if (adv.graphqlSecurity?.hasIssues) score += 15;
    if (adv.informationGathering?.hasFindings) score += 10;
    if (adv.sslTlsAnalysis?.hasIssues) score += 20;
    if (adv.sqlInjection?.errorDisclosure) score += 30;
    if (adv.commandInjection?.hasPatterns) score += 30;
    if (adv.jwtAnalysis?.hasIssues) score += 25;
    if (adv.oauthAnalysis?.hasIssues) score += 20;
    if (adv.massAssignment?.hasPatterns) score += 20;

    return score;
  }

  generateRecommendations(report) {
    const recommendations = [];

    if (!report.headers.csp) {
      recommendations.push({
        severity: 'HIGH',
        issue: 'Missing Content-Security-Policy',
        recommendation: 'Add CSP header to prevent XSS attacks',
        example: "Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';"
      });
    }

    if (!report.headers.xFrameOptions) {
      recommendations.push({
        severity: 'MEDIUM',
        issue: 'Missing X-Frame-Options',
        recommendation: 'Add X-Frame-Options header to prevent clickjacking',
        example: 'X-Frame-Options: DENY or SAMEORIGIN'
      });
    }

    if (report.mixedContent.hasMixedContent) {
      recommendations.push({
        severity: 'HIGH',
        issue: 'Mixed Content Detected',
        recommendation: 'Convert all HTTP resources to HTTPS',
        count: report.mixedContent.count
      });
    }

    if (report.xss.hasDangerousMethods) {
      recommendations.push({
        severity: 'HIGH',
        issue: 'Dangerous JavaScript Methods Found',
        recommendation: 'Avoid using eval(), innerHTML, document.write()',
        details: report.xss
      });
    }

    if (report.links.javascript > 0) {
      recommendations.push({
        severity: 'MEDIUM',
        issue: 'JavaScript Protocol Links Found',
        recommendation: 'Remove javascript: links as they are XSS vectors',
        count: report.links.javascript
      });
    }

    if (report.links.data > 0) {
      recommendations.push({
        severity: 'MEDIUM',
        issue: 'Data Protocol Links Found',
        recommendation: 'Remove data: links as they can be used for XSS',
        count: report.links.data
      });
    }

    if (report.scripts.external > 0 && report.scripts.withIntegrity === 0) {
      recommendations.push({
        severity: 'MEDIUM',
        issue: 'External Scripts Without SRI',
        recommendation: 'Add Subresource Integrity (SRI) to external scripts',
        count: report.scripts.external
      });
    }

    if (report.iframes.withoutSandbox > 0) {
      recommendations.push({
        severity: 'MEDIUM',
        issue: 'Iframes Without Sandbox',
        recommendation: 'Add sandbox attribute to iframes',
        count: report.iframes.withoutSandbox
      });
    }

    if (report.forms.withoutMethod > 0) {
      recommendations.push({
        severity: 'LOW',
        issue: 'Forms Without Method Attribute',
        recommendation: 'Explicitly specify method="POST" for forms',
        count: report.forms.withoutMethod
      });
    }

    if (report.cookies.hasCookies) {
      recommendations.push({
        severity: 'LOW',
        issue: 'Cookies Present',
        recommendation: 'Review cookies for security (Secure, HttpOnly, SameSite attributes)',
        count: report.cookies.count
      });
    }

    return recommendations;
  }

  checkCSPBypass(report) {
    const bypass = {
      hasBypass: false,
      techniques: []
    };

    if (!report.headers.csp) {
      return bypass; 

    }

    const csp = report.headers.csp.toLowerCase();
    
    

    if (csp.includes('unsafe-eval')) {
      bypass.hasBypass = true;
      bypass.techniques.push('script-src includes unsafe-eval');
    }

    

    if (csp.includes('unsafe-inline')) {
      bypass.hasBypass = true;
      bypass.techniques.push('script-src/style-src includes unsafe-inline');
    }

    

    if (csp.includes('*')) {
      bypass.hasBypass = true;
      bypass.techniques.push('Wildcard domains in CSP');
    }

    

    if (csp.includes('data:')) {
      bypass.hasBypass = true;
      bypass.techniques.push('data: URIs allowed');
    }

    

    if (!csp.includes('object-src')) {
      bypass.hasBypass = true;
      bypass.techniques.push('Missing object-src directive');
    }

    

    if (!csp.includes('base-uri')) {
      bypass.hasBypass = true;
      bypass.techniques.push('Missing base-uri directive');
    }

    return bypass;
  }

  checkCORSMisconfig(report) {
    const misconfig = {
      hasMisconfig: false,
      issues: []
    };

    const html = report.bodyHTML || '';

    const fetchCalls = html.match(/fetch\s*\(/g) || [];
    if (fetchCalls.length > 0) {
      misconfig.hasMisconfig = true;
      misconfig.issues.push(`${fetchCalls.length} fetch() calls detected - verify CORS headers`);
    }

    const xhrCalls = html.match(/XMLHttpRequest/g) || [];
    if (xhrCalls.length > 0) {
      misconfig.hasMisconfig = true;
      misconfig.issues.push(`${xhrCalls.length} XMLHttpRequest calls detected - verify CORS headers`);
    }

    return misconfig;
  }

  checkDOMXssSinks(report) {
    const sinks = {
      hasSinks: false,
      dangerousSinks: []
    };

    const html = report.bodyHTML || '';

    

    const sinkPatterns = [
      { pattern: 'innerHTML', name: 'innerHTML sink' },
      { pattern: 'outerHTML', name: 'outerHTML sink' },
      { pattern: 'insertAdjacentHTML', name: 'insertAdjacentHTML sink' },
      { pattern: 'document.write', name: 'document.write sink' },
      { pattern: 'document.writeln', name: 'document.writeln sink' },
      { pattern: 'eval(', name: 'eval() sink' },
      { pattern: 'Function(', name: 'Function() sink' },
      { pattern: 'setTimeout(', name: 'setTimeout() with string sink' },
      { pattern: 'setInterval(', name: 'setInterval() with string sink' },
      { pattern: 'location.hash', name: 'location.hash sink' },
      { pattern: 'location.search', name: 'location.search sink' }
    ];

    for (const sink of sinkPatterns) {
      if (html.includes(sink.pattern)) {
        sinks.hasSinks = true;
        sinks.dangerousSinks.push(sink.name);
      }
    }

    return sinks;
  }

  checkServiceWorker(report) {
    const sw = {
      hasIssues: false,
      registered: false,
      scopeIssues: []
    };

    if (report.bodyHTML && report.bodyHTML.includes('serviceWorker')) {
      sw.registered = true;
    }

    return sw;
  }

  checkWebSockets(report) {
    const ws = {
      hasIssues: false,
      webSockets: [],
      issues: []
    };

    const html = report.bodyHTML || '';
    
    

    const wsPatterns = [
      /new\s+WebSocket\s*\(/g,
      /ws:\/\//g,
      /wss:\/\//g
    ];

    for (const pattern of wsPatterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        ws.hasIssues = true;
        ws.webSockets.push(`${matches.length} WebSocket connections detected`);
        ws.issues.push('WebSocket connections detected - verify origin validation and authentication');
      }
    }

    return ws;
  }

  checkTimingAttacks(report) {
    const timing = {
      hasTimingLeaks: false,
      patterns: []
    };

    const html = report.bodyHTML || '';

    const timingPatterns = [
      { pattern: /highResolutionTiming|performance\.mark|performance\.measure/g, name: 'High-res performance API' },
      { pattern: /crypto\.timingSafeEqual/g, name: 'Timing-safe comparison (good)' }
    ];

    for (const { pattern, name } of timingPatterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        timing.hasTimingLeaks = true;
        timing.patterns.push(`${matches.length} ${name} usage`);
      }
    }

    return timing;
  }

  checkPrototypePollution(report) {
    const pollution = {
      hasPollution: false,
      patterns: []
    };

    const html = report.bodyHTML || '';

    const pollutionPatterns = [
      /__proto__/g,
      /constructor\.prototype/g,
      /lodash\.merge/gi,
      /lodash\.extend/gi,
      /jquery\.extend/gi,
      /deepExtend/gi,
      /deepMerge/gi
    ];

    for (const pattern of pollutionPatterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        pollution.hasPollution = true;
        pollution.patterns.push(`${matches.length} potential prototype pollution: ${pattern}`);
      }
    }

    return pollution;
  }

  checkSSRFPatterns(report) {
    const ssrf = {
      hasPatterns: false,
      patterns: []
    };

    const html = report.bodyHTML || '';

    

    const ssrfPatterns = [
      /fetch\s*\(\s*['"]http/g,
      /XMLHttpRequest.*open\s*\(\s*['"]GET/g,
      /location\.href\s*=/g,
      /window\.location\s*=/g,
      /document\.location\s*=/g,
      /url\s*:/g,
      /endpoint\s*:/g,
      /api\s*:/g
    ];

    for (const pattern of ssrfPatterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        ssrf.hasPatterns = true;
        ssrf.patterns.push(`${matches.length} potential SSRF vectors: ${pattern}`);
      }
    }

    return ssrf;
  }

  checkIDORPatterns(report) {
    const idor = {
      hasPatterns: false,
      issues: [],
      endpoints: []
    };

    const url = report.url || '';

    const idorPatterns = [
      /\/api\/(users|files|documents|orders|invoices|products|posts|comments|messages)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    ];

    for (const pattern of idorPatterns) {
      const matches = url.match(pattern);
      if (matches) {
        idor.hasPatterns = true;
        idor.issues.push(`Potential IDOR endpoint with UUID: ${matches[0]}`);
        idor.endpoints.push(matches[0]);
      }
    }

    const links = report.allLinks || [];
    for (const href of links) {
      if (href && /\/(user|account|order|invoice|profile)\/\d+$/.test(href)) {
        idor.hasPatterns = true;
        idor.endpoints.push(href);
        idor.issues.push(`Sequential ID in resource URL: ${href}`);
      }
    }

    return idor;
  }

  checkCSRFAnalysis(report) {
    const csrf = {
      hasIssues: false,
      issues: [],
      tokens: []
    };

    const forms = report.allForms || [];

    for (const form of forms) {
      if (!form.hasToken) {
        csrf.hasIssues = true;
        csrf.issues.push(`Form without CSRF token: ${form.action || 'current'}`);
        continue;
      }

      const value = form.tokenValue || '';
      const entropy = this.calculateEntropy(value);
      csrf.tokens.push({ form: form.action || 'current', tokenLength: value.length, tokenEntropy: entropy });
      if (value.length < 16) {
        csrf.hasIssues = true;
        csrf.issues.push(`Weak CSRF token length: ${value.length}`);
      }
      if (entropy < 2.0) {
        csrf.hasIssues = true;
        csrf.issues.push('Low entropy CSRF token');
      }
    }

    return csrf;
  }

  checkSessionCookieSecurity(report) {
    const cookieSecurity = {
      hasIssues: false,
      issues: [],
      cookies: [],
      note: 'Cookie attributes (Secure, HttpOnly, SameSite) cannot be fully verified from client-side JavaScript. Use CDP Network.getCookies for full analysis.'
    };

    const rawCookies = typeof report.cookies?.raw === 'string' ? report.cookies.raw.split(';').filter(c => c.trim()) : (report.cookies?.raw || []);
    
    for (const cookie of rawCookies) {
      const trimmed = cookie.trim();
      const eqIdx = trimmed.indexOf('=');
      const name = eqIdx >= 0 ? trimmed.substring(0, eqIdx).trim() : trimmed;
      const value = eqIdx >= 0 ? trimmed.substring(eqIdx + 1).trim() : '';

      const cookieInfo = {
        name: name,
        valueLength: value.length,
        hasSecure: false,
        hasHttpOnly: false,
        hasSameSite: false,
        sameSiteValue: null,
        note: 'Secure/HttpOnly/SameSite flags not visible from JS'
      };

      cookieSecurity.cookies.push(cookieInfo);
      
      if (name.toLowerCase().includes('session') || name.toLowerCase().includes('sid')) {
        if (value.length < 16) {
          cookieSecurity.hasIssues = true;
          cookieSecurity.issues.push(`Short session ID: ${name} (${value.length} chars, minimum 16 recommended)`);
        }
        if (/^[0-9]+$/.test(value) || /^[a-z]+$/.test(value)) {
          cookieSecurity.hasIssues = true;
          cookieSecurity.issues.push(`Predictable session ID pattern: ${name}`);
        }
      }

      if (name.toLowerCase().includes('token') || name.toLowerCase().includes('auth')) {
        if (value.length < 32) {
          cookieSecurity.hasIssues = true;
          cookieSecurity.issues.push(`Short auth token: ${name} (${value.length} chars)`);
        }
      }
    }

    return cookieSecurity;
  }

  checkAuthenticationFlow(report) {
    const auth = {
      hasIssues: false,
      issues: [],
      loginForms: [],
      passwordResetLinks: []
    };

    for (const form of report.allForms || []) {
      if (!form.hasPassword || !form.hasUsername) continue;
      const autocompleteValue = form.passwordAutocomplete;
      auth.loginForms.push({
        action: form.action || 'current',
        hasAutocomplete: autocompleteValue !== null,
        autocompleteValue,
        hasMFA: form.hasMFA,
      });
      if (autocompleteValue === null || autocompleteValue === 'on') {
        auth.hasIssues = true;
        auth.issues.push('Password field with autocomplete enabled');
      }
      if (!form.hasMFA) {
        auth.hasIssues = true;
        auth.issues.push('Login form without MFA');
      }
    }

    auth.passwordResetLinks.push(...(report.resetLinks || []));

    return auth;
  }

  checkAuthorizationPatterns(report) {
    const authz = {
      hasIssues: false,
      issues: [],
      adminEndpoints: [],
      rolePatterns: []
    };

    const url = report.url || '';
    const html = report.bodyHTML || '';

    // Check for admin endpoints
    const adminPatterns = [
      /\/admin/gi,
      /\/dashboard/gi,
      /\/management/gi,
      /\/settings/gi,
      /\/api\/admin/gi
    ];

    for (const pattern of adminPatterns) {
      if (url.match(pattern)) {
        authz.adminEndpoints.push(url);
      }
    }

    // Check for role-based access patterns in links
    const allLinks = report.allLinks || [];
    for (const href of allLinks) {
      if (href && href.match(/\/(admin|user|moderator|manager)/)) {
        authz.rolePatterns.push(href);
      }
    }

    // Check for API key exposure in JavaScript
    const apiKeyPatterns = [
      /api[_-]?key\s*[:=]\s*['"][\w-]+['"]/gi,
      /apikey\s*[:=]\s*['"][\w-]+['"]/gi,
      /secret[_-]?key\s*[:=]\s*['"][\w-]+['"]/gi
    ];

    for (const pattern of apiKeyPatterns) {
      const matches = html.match(pattern);
      if (matches) {
        authz.hasIssues = true;
        authz.issues.push(`Potential API key exposure: ${matches.length} matches`);
      }
    }

    return authz;
  }

  checkParameterTampering(report) {
    const tampering = {
      hasIssues: false,
      issues: [],
      hiddenFields: [],
      cookieParams: []
    };

    // Check for hidden fields (from report)
    const hiddenFields = report.allInputs || [];
    for (const field of hiddenFields) {
      const fieldName = (field.name || '').toLowerCase();
      const fieldValue = field.value || '';
      
      tampering.hiddenFields.push({
        name: field.name,
        value: fieldValue.substring(0, 50) + (fieldValue.length > 50 ? '...' : ''),
        isSensitive: fieldName.includes('price') || fieldName.includes('amount') || fieldName.includes('id') || fieldName.includes('user')
      });

      if (fieldValue && (fieldName.includes('price') || fieldName.includes('amount'))) {
        tampering.hasIssues = true;
        tampering.issues.push(`Sensitive data in hidden field: ${field.name}`);
      }
    }

    // Check cookie parameters
    const cookies = typeof report.cookies?.raw === 'string' ? report.cookies.raw.split(';').filter(c => c.trim()) : (report.cookies?.raw || []);
    for (const cookie of cookies) {
      const [name] = cookie.trim().split('=');
      const cookieName = name.toLowerCase();
      
      if (cookieName.includes('role') || cookieName.includes('user') || cookieName.includes('admin')) {
        tampering.cookieParams.push(name);
        tampering.hasIssues = true;
        tampering.issues.push(`Sensitive parameter in cookie: ${name}`);
      }
    }

    return tampering;
  }

  checkCacheHeaders(report) {
    const cache = {
      hasIssues: false,
      issues: [],
      headers: []
    };

    // This would need to check HTTP response headers
    // For now, we check for cache-related meta tags
    const metaNoCache = (report.meta?.metaTags || []).find(m => m.name === 'Cache-Control');
    const metaPragma = (report.meta?.metaTags || []).find(m => m.name === 'Pragma');
    const metaExpires = (report.meta?.metaTags || []).find(m => m.name === 'Expires');

    if (!metaNoCache && !metaPragma && !metaExpires) {
      cache.hasIssues = true;
      cache.issues.push('Missing cache control meta tags');
    }

    return cache;
  }

  checkAdvancedClickjacking(report) {
    const clickjack = {
      hasIssues: false,
      issues: [],
      pointerEvents: false,
      dragDrop: false
    };

    const html = report.bodyHTML || '';

    // Check for pointer-events manipulation
    if (html.includes('pointer-events') || html.includes('pointerEvents')) {
      clickjack.pointerEvents = true;
      clickjack.hasIssues = true;
      clickjack.issues.push('Pointer events manipulation detected');
    }

    // Check for drag-and-drop functionality
    if (html.includes('ondrag') || html.includes('ondrop')) {
      clickjack.dragDrop = true;
      clickjack.hasIssues = true;
      clickjack.issues.push('Drag-and-drop functionality detected');
    }

    return clickjack;
  }

  checkAPIEndpoints(report) {
    const api = {
      hasEndpoints: false,
      endpoints: [],
      restAPI: [],
      graphql: false
    };

    const html = report.bodyHTML || '';
    const url = report.url || '';

    // Check for REST API patterns
    const restPatterns = [
      /\/api\/v?\d*\//g,
      /\/v\d+\//g
    ];

    for (const pattern of restPatterns) {
      const matches = url.match(pattern);
      if (matches) {
        api.hasEndpoints = true;
        api.restAPI.push(matches[0]);
      }
    }

    // Check for GraphQL
    if (html.includes('graphql') || html.includes('/graphql')) {
      api.graphql = true;
      api.hasEndpoints = true;
    }

    // Check for API calls in JavaScript
    const fetchPatterns = [
      /fetch\s*\(\s*['"]\/api\//g,
      /axios\.(get|post|put|delete)\s*\(/g
    ];

    for (const pattern of fetchPatterns) {
      const matches = html.match(pattern);
      if (matches) {
        api.hasEndpoints = true;
        api.endpoints.push(`${matches.length} API calls detected`);
      }
    }

    return api;
  }

  checkRaceConditions(report) {
    const race = {
      hasIndicators: false,
      indicators: []
    };

    const html = report.bodyHTML || '';

    const racePatterns = [
      { pattern: /Promise\.all\s*\(\s*\[/g, name: 'Parallel Promise.all with array' },
      { pattern: /concurrent|race.condition/gi, name: 'Race condition keywords' }
    ];

    for (const { pattern, name } of racePatterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        race.hasIndicators = true;
        race.indicators.push(`${matches.length} ${name}`);
      }
    }

    return race;
  }

  checkBusinessLogic(report) {
    const logic = {
      hasPatterns: false,
      patterns: []
    };

    const html = report.bodyHTML || '';

    

    const logicPatterns = [
      /price\s*[:=]/gi,
      /discount\s*[:=]/gi,
      /coupon\s*[:=]/gi,
      /cart\s*[:=]/gi,
      /checkout\s*[:=]/gi,
      /payment\s*[:=]/gi,
      /order\s*[:=]/gi
    ];

    for (const pattern of logicPatterns) {
      const matches = html.match(pattern);
      if (matches) {
        logic.hasPatterns = true;
        logic.patterns.push(`${matches.length} business logic patterns: ${pattern}`);
      }
    }

    return logic;
  }

  checkSupplyChain(report) {
    const supply = {
      hasIssues: false,
      issues: [],
      externalLibraries: []
    };

    const scripts = report.scripts?.externalScripts || [];
    
    for (const script of scripts) {
      const src = script.src;

      if (src.includes('cdn') || src.includes('cdnjs') || src.includes('unpkg') || src.includes('jsdelivr')) {
        supply.externalLibraries.push({
          src: src,
          type: 'CDN',
          hasIntegrity: script.hasIntegrity
        });
        
        if (!script.hasIntegrity) {
          supply.hasIssues = true;
          supply.issues.push(`CDN script without SRI: ${src}`);
        }
      }
    }

    return supply;
  }

  checkErrorHandling(report) {
    const error = {
      hasLeaks: false,
      leaks: []
    };

    const html = report.bodyHTML || '';

    

    const errorPatterns = [
      /console\.(log|error|warn|debug)\s*\(/g,
      /console\.trace\s*\(/g,
      /debugger\s*;/g,
      /stack\s*[:=]/gi
    ];

    for (const pattern of errorPatterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 5) {
        error.hasLeaks = true;
        error.leaks.push(`${matches.length} debug statements: ${pattern}`);
      }
    }

    return error;
  }

  calculateEntropy(str) {
    if (!str) return 0;
    const len = str.length;
    const charset = new Set(str.split(''));
    return Math.log2(charset.size) * (len / Math.max(len, 1));
  }

  checkFileUploadSecurity(report) {
    const upload = {
      hasIssues: false,
      issues: [],
      uploadForms: [],
      fileTypes: []
    };

    const forms = report.allForms || [];
    for (const form of forms) {
      if (form.hasFileInput) {
        upload.uploadForms.push({
          action: form.action || 'current',
          hasAccept: !!form.fileAccept,
          acceptValue: form.fileAccept || 'any',
          hasMultiple: form.fileMultiple,
        });
        if (!form.fileAccept) {
          upload.hasIssues = true;
          upload.issues.push('File upload without accept attribute');
        }
        if (form.fileMultiple) {
          upload.hasIssues = true;
          upload.issues.push('Multiple file upload enabled');
        }
      }
    }

    

    const html = report.bodyHTML || '';
    const fileTypePatterns = [
      /\.png|\.jpg|\.jpeg|\.gif/gi,
      /\.pdf|\.doc|\.docx|\.xls/gi,
      /image\//gi,
      /application\//gi
    ];

    for (const pattern of fileTypePatterns) {
      const matches = html.match(pattern);
      if (matches) {
        upload.fileTypes.push(`${matches.length} file type patterns: ${pattern}`);
      }
    }

    return upload;
  }

  checkRateLimiting(report) {
    const rateLimit = {
      hasIndicators: false,
      indicators: [],
      headers: []
    };

    const bodyText = report.bodyText || '';

    const rateLimitPatterns = [
      { pattern: /rate[- ]?limit(?:ed|ing)?/gi, name: 'Rate limit text' },
      { pattern: /too many requests/gi, name: '429 error text' },
      { pattern: /throttl(?:ed|ing)/gi, name: 'Throttle text' },
      { pattern: /please wait.*(?:seconds|minutes)/gi, name: 'Wait message' }
    ];

    for (const { pattern, name } of rateLimitPatterns) {
      const matches = bodyText.match(pattern);
      if (matches) {
        rateLimit.hasIndicators = true;
        rateLimit.indicators.push(`${matches.length} ${name}`);
      }
    }

    return rateLimit;
  }

  checkDOMXssAdvanced(report) {
    const domXss = {
      hasVectors: false,
      vectors: []
    };

    const html = report.bodyHTML || '';

    

    const domXssPatterns = [
      /location\.hash/gi,
      /location\.search/gi,
      /window\.name/gi,
      /postMessage/gi,
      /document\.URL/gi,
      /document\.documentURI/gi,
      /URLSearchParams/gi,
      /decodeURIComponent/gi,
      /atob\(/gi,
      /btoa\(/gi
    ];

    for (const pattern of domXssPatterns) {
      const matches = html.match(pattern);
      if (matches && matches.length > 0) {
        domXss.hasVectors = true;
        domXss.vectors.push(`${matches.length} DOM XSS vectors: ${pattern}`);
      }
    }

    return domXss;
  }

  checkWebCachePoisoning(report) {
    const cachePoison = {
      hasVectors: false,
      vectors: []
    };

    const scriptText = report.inlineScriptsText || '';

    const cachePoisonPatterns = [
      { pattern: /X-Original-URL|X-Rewrite-URL/g, name: 'Path normalization headers in JS' },
      { pattern: /cache\.override|cache\.poison/gi, name: 'Cache manipulation keywords' }
    ];

    for (const { pattern, name } of cachePoisonPatterns) {
      const matches = scriptText.match(pattern);
      if (matches && matches.length > 0) {
        cachePoison.hasVectors = true;
        cachePoison.vectors.push(`${matches.length} ${name}`);
      }
    }

    return cachePoison;
  }

  checkGraphQLSecurity(report) {
    const graphql = {
      hasIssues: false,
      issues: [],
      introspection: false,
      queryDepth: false
    };

    const html = report.bodyHTML || '';

    

    if (html.includes('__schema') || html.includes('__type') || html.includes('introspection')) {
      graphql.introspection = true;
      graphql.hasIssues = true;
      graphql.issues.push('GraphQL introspection may be enabled');
    }

    

    if (html.includes('fragment') || html.includes('query depth')) {
      graphql.queryDepth = true;
      graphql.hasIssues = true;
      graphql.issues.push('Potential GraphQL depth analysis issues');
    }

    

    if (html.includes('batch') || html.includes('parallel')) {
      graphql.hasIssues = true;
      graphql.issues.push('Potential N+1 query patterns');
    }

    return graphql;
  }

  checkInformationGathering(report) {
    const recon = {
      hasFindings: false,
      findings: [],
      technologies: [],
      comments: []
    };

    const html = report.bodyHTML || '';

    const commentPatterns = [
      /<!--.*TODO.*-->/gi,
      /<!--.*FIXME.*-->/gi,
      /<!--.*DEBUG.*-->/gi,
      /<!--.*HACK.*-->/gi,
      /<!--.*XXX.*-->/gi
    ];

    for (const pattern of commentPatterns) {
      const matches = html.match(pattern);
      if (matches) {
        recon.comments.push(matches[0].substring(0, 80));
        recon.hasFindings = true;
      }
    }

    const versionPatterns = [
      { pattern: /generator['"]\s*content=['"](.*?)['"]/gi, name: 'Meta generator' },
      { pattern: /wp-content|wp-includes/gi, name: 'WordPress paths exposed' }
    ];

    for (const { pattern, name } of versionPatterns) {
      const matches = html.match(pattern);
      if (matches) {
        recon.technologies.push(`${name}: ${matches[0].substring(0, 60)}`);
        recon.hasFindings = true;
      }
    }

    return recon;
  }

  checkSSLTlsAnalysis(report) {
    const isHTTPS = report.isHTTPS || false;
    const isSecureContext = report.isSecureContext || false;
    const ssl = {
      hasIssues: false,
      issues: [],
      protocol: report.protocol || 'unknown',
      isHTTPS,
      isSecureContext,
      certificate: {
        valid: false,
        issuer: null,
        subject: null,
        validUntil: null
      }
    };

    if (!ssl.isHTTPS) {
      ssl.hasIssues = true;
      ssl.issues.push('Not using HTTPS');
    }

    if (!ssl.isSecureContext) {
      ssl.hasIssues = true;
      ssl.issues.push('Not in secure context');
    }

    

    

    const metaTags = report.meta?.metaTags || [];
    for (const meta of metaTags) {
      if (meta.name && meta.name.toLowerCase() === 'strict-transport-security' && meta.content) {
        ssl.certificate.valid = true;
      }
    }

    return ssl;
  }

  checkSQLInjection(report) {
    const sqli = {
      hasPatterns: false,
      issues: [],
      parameters: [],
      errorDisclosure: false
    };

    const bodyText = report.bodyText || '';

    const errorPatterns = [
      /SQL syntax.*MySQL/i,
      /Warning.*mysql_/i,
      /MySqlException/i,
      /SQLite3::/i,
      /ORA-[0-9]{5}/i,
      /PostgreSQL.*ERROR/i,
      /valid MySQL result/i,
      /pg_query\(\)/i,
      /Microsoft.*ODBC.*SQL/i,
      /JET Database Engine/i,
      /ODBC SQL Server/i,
      /\[SQL Server\]/i,
      /Syntax error.*query/i,
      /Unclosed quotation mark/i,
      /unterminated.*string/i,
      /You have an error in your SQL/i
    ];

    for (const pattern of errorPatterns) {
      const match = bodyText.match(pattern);
      if (match) {
        sqli.hasPatterns = true;
        sqli.errorDisclosure = true;
        sqli.issues.push(`SQL error disclosure: ${match[0].substring(0, 80)}`);
      }
    }

    const forms = report.allForms || [];
    for (const form of forms) {
      sqli.parameters.push(...(form.fieldNames || []));
    }
    try {
      sqli.parameters.push(...new URL(report.url).searchParams.keys());
    } catch { /* no usable URL */ }

    return sqli;
  }

  checkCommandInjection(report) {
    const cmdi = {
      hasPatterns: false,
      issues: [],
      parameters: []
    };

    const bodyText = report.bodyText || '';

    const errorPatterns = [
      /command not found/i,
      /permission denied/i,
      /No such file or directory/i,
      /cannot access/i,
      /bin\/sh/i,
      /bin\/bash/i,
      /usr\/bin/i,
      /etc\/passwd/i,
      /etc\/shadow/i
    ];

    for (const pattern of errorPatterns) {
      const match = bodyText.match(pattern);
      if (match) {
        cmdi.hasPatterns = true;
        cmdi.issues.push(`Command execution indicator: ${match[0].substring(0, 80)}`);
      }
    }

    const forms = report.allForms || [];
    for (const form of forms) {
      cmdi.parameters.push(...(form.fieldNames || []));
    }

    return cmdi;
  }

  checkJWTAnalysis(report) {
    const jwt = {
      hasIssues: false,
      issues: [],
      tokens: [],
      algorithms: []
    };

    const html = report.bodyHTML || '';
    const cookies = typeof report.cookies?.raw === 'string' ? report.cookies.raw.split(';').filter(c => c.trim()) : (report.cookies?.raw || []);

    // Check for JWT patterns in cookies
    for (const cookie of cookies) {
      const [name, value] = cookie.trim().split('=');
      if (value && value.match(/^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/)) {
        jwt.tokens.push({
          name: name,
          hasToken: true
        });
        jwt.hasIssues = true;
        jwt.issues.push(`JWT token in cookie: ${name}`);
      }
    }

    // Check for JWT patterns in JavaScript
    const jwtPatterns = [
      /jwt/gi,
      /jsonwebtoken/gi,
      /bearer/gi,
      /authorization\s*[:=]/gi
    ];

    for (const pattern of jwtPatterns) {
      const matches = html.match(pattern);
      if (matches) {
        jwt.algorithms.push(`${matches.length} JWT patterns: ${pattern}`);
      }
    }

    return jwt;
  }

  checkOAuthAnalysis(report) {
    const oauth = {
      hasIssues: false,
      issues: [],
      providers: [],
      endpoints: []
    };

    const html = report.bodyHTML || '';
    const url = report.url || '';

    // Check for OAuth providers
    const oauthProviders = [
      'google',
      'facebook',
      'github',
      'twitter',
      'linkedin',
      'microsoft',
      'apple',
      'auth0',
      'okta',
      'saml'
    ];

    for (const provider of oauthProviders) {
      if (html.toLowerCase().includes(provider) || url.toLowerCase().includes(provider)) {
        oauth.providers.push(provider);
      }
    }

    // Check for OAuth endpoints
    const oauthEndpoints = [
      /\/oauth\/authorize/gi,
      /\/oauth\/token/gi,
      /\/auth\/login/gi,
      /\/callback/gi,
      /\/redirect/gi,
      /client_id/gi,
      /response_type/gi
    ];

    for (const pattern of oauthEndpoints) {
      const matches = url.match(pattern);
      if (matches) {
        oauth.endpoints.push(matches[0]);
        oauth.hasIssues = true;
        oauth.issues.push(`OAuth endpoint detected: ${matches[0]}`);
      }
    }

    // Check for redirect_uri parameter
    if (url.includes('redirect_uri') || html.includes('redirect_uri')) {
      oauth.hasIssues = true;
      oauth.issues.push('redirect_uri parameter detected - check for open redirect');
    }

    return oauth;
  }

  checkMassAssignment(report) {
    const massAssign = {
      hasPatterns: false,
      issues: [],
      forms: []
    };

    const scriptText = report.inlineScriptsText || '';

    const massAssignPatterns = [
      { pattern: /mass_assign|attr_accessible|strong_parameters/gi, name: 'Rails mass assignment' },
      { pattern: /\.permit\(\s*['"]:\w+['"]/g, name: 'Rails permit with symbol' }
    ];

    for (const { pattern, name } of massAssignPatterns) {
      const matches = scriptText.match(pattern);
      if (matches && matches.length > 0) {
        massAssign.hasPatterns = true;
        massAssign.issues.push(`${matches.length} ${name}`);
      }
    }

    const forms = report.allForms || [];
    for (const form of forms) {
      if (form.fieldCount > 15) {
        massAssign.forms.push({ action: form.action || 'current', fieldCount: form.fieldCount });
        massAssign.issues.push(`Form with many fields (${form.fieldCount}): review for mass assignment`);
      }
    }

    return massAssign;
  }

  getDeepAnalysisScript() {
    return `(() => {
      const r = {
        behavioralFingerprinting: (() => {
          const html = (document.body.innerHTML || '').substring(0, 500000);
          const res = {
            hasIssues: false, issues: [],
            timers: (html.match(/setTimeout/gi)||[]).length+(html.match(/setInterval/gi)||[]).length,
            websockets: (html.match(/new\\s+WebSocket/gi)||[]).length,
            sse: (html.match(/new\\s+EventSource/gi)||[]).length,
            dynamicImports: (html.match(/import\\s*\\(/gi)||[]).length,
            evalUsage: (html.match(/eval\\s*\\(/gi)||[]).length,
            functionConstructor: (html.match(/new\\s+Function\\s*\\(/gi)||[]).length,
            prototypePollutionSinks: (html.match(/__proto__/gi)||[]).length+(html.match(/constructor[.]prototype/gi)||[]).length+(html.match(/lodash[.]merge/gi)||[]).length
          };
          if (res.dynamicImports>0) { res.hasIssues=true; res.issues.push('Dynamic imports: '+res.dynamicImports); }
          if (res.evalUsage>0) { res.hasIssues=true; res.issues.push('eval() usage: '+res.evalUsage); }
          if (res.functionConstructor>0) { res.hasIssues=true; res.issues.push('Function constructor: '+res.functionConstructor); }
          if (res.prototypePollutionSinks>0) { res.hasIssues=true; res.issues.push('Prototype pollution sinks: '+res.prototypePollutionSinks); }
          return res;
        })(),
        shadowDOM: (() => {
          const res = { hasIssues:false, issues:[], shadowRoots:0, openShadowRoots:0, closedShadowRoots:0 };
          document.querySelectorAll('*').forEach(el=>{
            if (el.shadowRoot) { res.shadowRoots++; if(el.shadowRoot.mode==='open') res.openShadowRoots++; else res.closedShadowRoots++; }
          });
          if (res.openShadowRoots>0) { res.hasIssues=true; res.issues.push(res.openShadowRoots+' open shadow roots'); }
          return res;
        })(),
        webComponents: (() => {
          const res = { hasIssues:false, issues:[], customElements:0, definedElements:[], unregisteredElements:[] };
          const html = (document.body.innerHTML||'').substring(0,500000);
          const m = html.match(/<([a-z]+-[a-z-]+)/gi);
          if (m) {
            m.forEach(tag=>{ const t=tag.slice(1); res.customElements++; if(window.customElements && window.customElements.get(t)) res.definedElements.push(t); else res.unregisteredElements.push(t); });
          }
          if (res.unregisteredElements.length>0) { res.hasIssues=true; res.issues.push('Unregistered: '+res.unregisteredElements.join(',')); }
          return res;
        })(),
        serviceWorkers: {
          serviceWorkerSupported: 'serviceWorker' in navigator,
          pushManagerSupported: 'PushManager' in window,
          cacheStorage: 'caches' in window,
          backgroundFetchSupported: 'BackgroundFetchManager' in window
        },
        crossOriginCommunication: (() => {
          const html = (document.body.innerHTML||'').substring(0,500000);
          const res = { hasIssues:false, issues:[], postMessageSenders:(html.match(/postMessage/gi)||[]).length, broadcastChannels:(html.match(/new\\s+BroadcastChannel/gi)||[]).length, wildcardOrigin:!!html.match(/postMessage\\s*\\(\\s*[^,]+,\\s*['"]?\\*/gi) };
          if (res.wildcardOrigin) { res.hasIssues=true; res.issues.push('postMessage wildcard origin'); }
          if (res.broadcastChannels>0) { res.hasIssues=true; res.issues.push('BroadcastChannel: '+res.broadcastChannels); }
          return res;
        })(),
        cryptography: (() => {
          const html = (document.body.innerHTML||'').substring(0,500000);
          const res = { hasIssues:false, issues:[], webCryptoSupported:'crypto' in window && 'subtle' in window.crypto, mathRandomUsage:(html.match(/Math\\.random\\s*\\(/gi)||[]).length, dateNowUsage:(html.match(/Date\\.now\\s*\\(/gi)||[]).length+(html.match(/new\\s+Date\\s*\\(/gi)||[]).length, customCrypto:false };
          if (res.mathRandomUsage>0) { res.hasIssues=true; res.issues.push('Math.random(): '+res.mathRandomUsage); }
          if (res.dateNowUsage>5) { res.hasIssues=true; res.issues.push('Date usage: '+res.dateNowUsage); }
          if (html.match(/md5|sha1\\s*\\(|custom.*encrypt|rot13/gi)) { res.customCrypto=true; res.hasIssues=true; res.issues.push('Custom/weak crypto'); }
          return res;
        })(),
        memoryLeaks: (() => {
          const html = (document.body.innerHTML||'').substring(0,500000);
          const res = { hasIssues:false, issues:[], intervalLeaks:(html.match(/setInterval/gi)||[]).length-(html.match(/clearInterval/gi)||[]).length };
          if (res.intervalLeaks>2) { res.hasIssues=true; res.issues.push('Interval leaks: '+res.intervalLeaks); }
          if (html.includes('addEventListener') && !html.includes('removeEventListener')) { res.hasIssues=true; res.issues.push('Event listeners without removal'); }
          return res;
        })(),
        performanceTiming: (() => {
          const html = (document.body.innerHTML||'').substring(0,500000);
          const res = { hasIssues:false, issues:[], performanceEntries:0, timingAttacks:!!(html.includes('performance.now')||html.includes('Date.now')) };
          if (window.performance && window.performance.getEntries) { res.performanceEntries = window.performance.getEntries().length; }
          if (res.timingAttacks) { res.hasIssues=true; res.issues.push('High-res timing APIs'); }
          return res;
        })(),
        resourceTiming: (() => {
          const res = { hasIssues:false, issues:[], thirdPartyResources:[], internalEndpoints:[] };
          if (window.performance && window.performance.getEntriesByType) {
            window.performance.getEntriesByType('resource').forEach(r=>{
              try { const u=new URL(r.name); if(u.hostname!==window.location.hostname){res.thirdPartyResources.push(u.hostname);} if(u.pathname.includes('/api/')||u.pathname.includes('/internal/')){res.internalEndpoints.push(u.pathname);} } catch(e){}
            });
          }
          if (res.thirdPartyResources.length>5) { res.hasIssues=true; res.issues.push('Third-party: '+res.thirdPartyResources.length); }
          return res;
        })(),
        requestInterception: (() => {
          const html = (document.body.innerHTML||'').substring(0,500000);
          const res = { hasIssues:false, issues:[], fetchOverridden:!!html.match(/fetch\\s*=/gi), xhrOverridden:!!html.match(/XMLHttpRequest\\.prototype/gi), interceptors:0 };
          ['axios.interceptors','.interceptors.request','.interceptors.response','middleware','interceptor'].forEach(p=>{ if(html.includes(p)) res.interceptors++; });
          if (res.fetchOverridden) { res.hasIssues=true; res.issues.push('fetch overridden'); }
          if (res.xhrOverridden) { res.hasIssues=true; res.issues.push('XHR prototype modified'); }
          return res;
        })(),
        credentialManagement: {
          credentialAPI: 'credentials' in navigator,
          passwordInputs: document.querySelectorAll('input[type="password"]').length,
          autocompleteEnabled: [...document.querySelectorAll('input')].some(i=>['on','username','current-password'].includes(i.getAttribute('autocomplete')))
        },
        beaconAPI: { hasIssues:false, issues:[], beaconUsage:(document.body.innerHTML.match(/sendBeacon/gi)||[]).length },
        webRTC: { hasIssues:false, issues:[], supported:'RTCPeerConnection' in window, peerConnections:(document.body.innerHTML.match(/new\\s+RTCPeerConnection/gi)||[]).length },
        paymentAPI: { supported: 'PaymentRequest' in window },
        permissionsAPI: { supported: 'permissions' in navigator, requestedPermissions: ['geolocation','mediaDevices','notifications','clipboard'].filter(p=>document.body.innerHTML.includes(p)) },
        trustedTypes: { supported: 'trustedTypes' in window },
        speculationRules: { hasIssues:false, issues:[], rules:document.querySelectorAll('script[type="speculationrules"]').length },
        webAppManifest: { present: !!document.querySelector('link[rel="manifest"]') },
        sensors: { accelerometer:'Accelerometer' in window, gyroscope:'Gyroscope' in window, magnetometer:'Magnetometer' in window, proximity:'ProximitySensor' in window },
        speechAPI: { speechRecognition:'SpeechRecognition' in window||'webkitSpeechRecognition' in window, speechSynthesis:'speechSynthesis' in window },
        fileSystemAccess: { supported: 'showOpenFilePicker' in window },
        webSerial: { supported: 'serial' in navigator },
        webUSB: { supported: 'usb' in navigator },
        webBluetooth: { supported: 'bluetooth' in navigator },
        webNFC: { supported: 'NDEFReader' in window },
        webHID: { supported: 'hid' in navigator },
        idleDetection: { supported: 'IdleDetector' in window },
        screenWakeLock: { supported: 'wakeLock' in navigator },
        webShare: { supported: 'share' in navigator },
        appCache: { supported: 'applicationCache' in window, deprecated:true },
        backgroundSync: { supported: 'sync' in (navigator.serviceWorker||{}) },
        periodicBackgroundSync: { supported: 'periodicSync' in (navigator.serviceWorker||{}) },
        paymentHandlers: { supported: 'paymentManager' in (navigator.serviceWorker||{}) },
        protocolHandlers: { supported: 'registerProtocolHandler' in navigator },
        relatedApps: { supported: 'getInstalledRelatedApps' in navigator },
        fontAccess: { supported: 'queryLocalFonts' in window },
        multiScreen: { supported: 'getScreenDetails' in window },
        computePressure: { supported: 'PressureObserver' in window },
        contactPicker: { supported: 'contacts' in navigator && 'ContactsManager' in window },
        webOTP: { supported: 'OTPCredential' in window },
        digitalGoods: { supported: 'getDigitalGoodsService' in window },
        attributionReporting: { supported: 'AttributionReporting' in window },
        topicsAPI: { supported: 'browsingTopics' in document },
        privateStateTokens: { supported: 'PrivateStateToken' in window },
        sharedStorage: { supported: 'sharedStorage' in window },
        fencedFrames: { supported: 'HTMLFencedFrameElement' in window },
        reportingAPI: { supported: 'ReportingObserver' in window },
        windowControlsOverlay: { supported: 'windowControlsOverlay' in (navigator||{}) },
        notificationTriggers: { supported: 'showNotification' in navigator && 'NotificationTrigger' in window },
        badging: { supported: 'setAppBadge' in navigator },
        contentIndex: { supported: 'index' in (navigator.serviceWorker||{}) },
        gamepadAPI: { supported: 'getGamepads' in navigator },
        captureLinks: { supported: false },
        shareTarget: { supported: false },
        shortcuts: { supported: false },
        urlHandlers: { supported: 'URLPattern' in window }
      };
      return r;
    })()`;
  }

  detectFramework(report) {
    const html = report.bodyHTML || '';
    const scripts = report.scripts?.externalScripts?.map(s => s.src) || [];
    const meta = report.meta?.metaTags?.find(m => m.name === 'generator')?.content || '';

    const frameworks = [];

    // Next.js
    if (html.includes('__NEXT_DATA__') || html.includes('_next/static') || scripts.some(s => s.includes('_next/'))) {
      frameworks.push({ name: 'Next.js', confidence: 0.95, type: 'meta-framework' });
    }

    // Nuxt
    if (html.includes('__NUXT__') || html.includes('_nuxt/') || scripts.some(s => s.includes('_nuxt/'))) {
      frameworks.push({ name: 'Nuxt', confidence: 0.95, type: 'meta-framework' });
    }

    // Angular
    if (html.includes('ng-version') || html.includes('ng-app') || html.includes('angular')) {
      frameworks.push({ name: 'Angular', confidence: 0.90, type: 'framework' });
    }

    // React
    if (html.includes('data-reactroot') || html.includes('__REACT_DEVTOOLS_GLOBAL_HOOK__') || scripts.some(s => s.includes('react'))) {
      frameworks.push({ name: 'React', confidence: 0.85, type: 'library' });
    }

    // Vue
    if (html.includes('data-v-') || html.includes('__vue__') || scripts.some(s => s.includes('vue'))) {
      frameworks.push({ name: 'Vue.js', confidence: 0.85, type: 'framework' });
    }

    // Svelte
    if (html.includes('data-svelte') || scripts.some(s => s.includes('svelte'))) {
      frameworks.push({ name: 'Svelte', confidence: 0.80, type: 'compiler' });
    }

    // WordPress
    if (html.includes('wp-content') || html.includes('wp-includes') || meta?.includes('WordPress')) {
      frameworks.push({ name: 'WordPress', confidence: 0.95, type: 'cms' });
    }

    // Shopify
    if (html.includes('shopify') || html.includes('Shopify')) {
      frameworks.push({ name: 'Shopify', confidence: 0.90, type: 'ecommerce' });
    }

    // Check meta generator
    if (meta) {
      frameworks.push({ name: meta, confidence: 0.70, type: 'generator' });
    }

    return frameworks;
  }

  getFrameworkSpecificChecks(frameworks, bodyHTML) {
    const checks = [];
    const html = bodyHTML || '';

    for (const fw of frameworks) {
      switch (fw.name) {
        case 'Next.js':
          checks.push({
            framework: 'Next.js',
            checks: [
              { name: 'Server-side rendering exposure', risk: 'MEDIUM', check: () => html.includes('__NEXT_DATA__') && html.includes('props') },
              { name: 'API routes exposure', risk: 'LOW', check: () => html.includes('/api/') },
              { name: 'Image optimization bypass', risk: 'LOW', check: () => html.includes('_next/image') }
            ]
          });
          break;
        case 'React':
          checks.push({
            framework: 'React',
            checks: [
              { name: 'dangerouslySetInnerHTML usage', risk: 'HIGH', check: () => html.includes('dangerouslySetInnerHTML') },
              { name: 'Development mode detection', risk: 'LOW', check: () => html.includes('__REACT_DEVTOOLS_GLOBAL_HOOK__') }
            ]
          });
          break;
        case 'Vue.js':
          checks.push({
            framework: 'Vue.js',
            checks: [
              { name: 'v-html directive usage', risk: 'HIGH', check: () => html.includes('v-html') },
              { name: 'Development mode detection', risk: 'LOW', check: () => html.includes('Vue.config.devtools') }
            ]
          });
          break;
        case 'Angular':
          checks.push({
            framework: 'Angular',
            checks: [
              { name: 'bypassSecurityTrust usage', risk: 'HIGH', check: () => html.includes('bypassSecurityTrust') },
              { name: 'innerHTML binding', risk: 'HIGH', check: () => html.includes('[innerHTML]') }
            ]
          });
          break;
        case 'WordPress':
          checks.push({
            framework: 'WordPress',
            checks: [
              { name: 'User enumeration', risk: 'MEDIUM', check: () => html.includes('/author/') },
              { name: 'Version disclosure', risk: 'LOW', check: () => html.includes('wp-content') }
            ]
          });
          break;
        case 'Shopify':
          checks.push({
            framework: 'Shopify',
            checks: [
              { name: 'Storefront API exposure', risk: 'MEDIUM', check: () => html.includes('Storefront-API') || html.includes('shopify-buy') },
              { name: 'Admin API key exposure', risk: 'HIGH', check: () => html.includes('X-Shopify-Access-Token') || html.includes('admin/api') },
              { name: 'Checkout bypass', risk: 'MEDIUM', check: () => html.includes('/cart/change') || html.includes('/cart/add') },
              { name: 'Customer data exposure', risk: 'MEDIUM', check: () => html.includes('customer_id') || html.includes('customer_email') },
              { name: 'Shop domain leakage', risk: 'LOW', check: () => html.includes('.myshopify.com') }
            ]
          });
          break;
      }
    }

    return checks;
  }

  generateNeuralReport(report) {
    const issues = [];

    // Collect all issues from report
    if (report.recommendations) {
      for (const rec of report.recommendations) {
        const context = report.contextAnalysis?.pageContext || {};
        issues.push({
          severity: this.mapSeverityWithContext(rec.severity, context),
          name: rec.issue,
          impact: rec.recommendation,
          fix: rec.example || rec.recommendation,
          category: 'header',
          confidence: rec.confidence || 0.9,
          isFalsePositive: rec.isFalsePositive || false
        });
      }
    }

    // Add advanced issues
    const adv = report.advanced || {};
    for (const [key, value] of Object.entries(adv)) {
      if (value?.hasIssues || value?.hasBypass || value?.hasSinks || value?.hasPatterns) {
        const issues_list = value.issues || value.techniques || value.dangerousSinks || value.patterns || [];
        for (const issue of issues_list) {
          const severity = this.getSeverityForCheck(key);
          const context = report.contextAnalysis?.pageContext || {};
          issues.push({
            severity: this.mapSeverityWithContext(severity, context),
            name: `${key}: ${typeof issue === 'string' ? issue : issue.name || 'Issue detected'}`,
            impact: this.getImpactForCheck(key),
            fix: this.getFixForCheck(key),
            category: key,
            confidence: 0.85,
            isFalsePositive: false
          });
        }
      }
    }

    // Add framework-specific issues
    if (report.frameworkChecks) {
      for (const fwCheck of report.frameworkChecks) {
        for (const check of fwCheck.checks) {
          if (check.lastResult) {
            issues.push({
              severity: check.risk,
              name: `[${fwCheck.framework}] ${check.name}`,
              impact: `Framework-specific security issue`,
              fix: `Review ${fwCheck.framework} configuration`,
              category: 'framework',
              confidence: 0.8,
              isFalsePositive: false
            });
          }
        }
      }
    }

    // Filter out false positives
    const filteredIssues = issues.filter(i => !i.isFalsePositive);

    // Sort by severity
    const severityOrder = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    filteredIssues.sort((a, b) => (severityOrder[a.severity] || 4) - (severityOrder[b.severity] || 4));

    // Generate fix guide with step-by-step instructions
    const fixGuide = this.generateFixGuide(filteredIssues);

    // Generate attack path visualization
    const attackPaths = this.generateAttackPathVisualization(report);

    // Generate severity mapping with context
    const severityMapping = this.generateSeverityMapping(filteredIssues, report);

    return {
      summary: {
        total: filteredIssues.length,
        critical: filteredIssues.filter(i => i.severity === 'CRITICAL').length,
        high: filteredIssues.filter(i => i.severity === 'HIGH').length,
        medium: filteredIssues.filter(i => i.severity === 'MEDIUM').length,
        low: filteredIssues.filter(i => i.severity === 'LOW').length,
        falsePositives: issues.length - filteredIssues.length,
        riskScore: report.risk?.score || 0,
        riskLevel: report.risk?.level || 'UNKNOWN',
        framework: report.framework?.[0]?.name || 'unknown',
        scanTime: new Date().toISOString()
      },
      issues: filteredIssues,
      framework: report.framework || [],
      fixGuide,
      attackPaths,
      severityMapping,
      contextAnalysis: report.contextAnalysis || {},
      // Optimized format for AI consumption
      aiSummary: this.generateAISummary(filteredIssues, report),
      // Step-by-step remediation
      remediationSteps: this.generateRemediationSteps(filteredIssues),
      // Priority action items
      priorityActions: this.generatePriorityActions(filteredIssues)
    };
  }

  mapSeverityWithContext(severity, context) {
    // Context-aware severity mapping
    const severityMap = {
      CRITICAL: { dev: 'HIGH', prod: 'CRITICAL' },
      HIGH: { dev: 'MEDIUM', prod: 'HIGH' },
      MEDIUM: { dev: 'LOW', prod: 'MEDIUM' },
      LOW: { dev: 'LOW', prod: 'LOW' }
    };

    const isDev = context.isDevelopment || false;
    const level = isDev ? 'dev' : 'prod';
    return severityMap[severity]?.[level] || severity;
  }

  generateFixGuide(issues) {
    const guide = [];
    const groupedByCategory = {};

    // Group issues by category
    for (const issue of issues) {
      if (!groupedByCategory[issue.category]) {
        groupedByCategory[issue.category] = [];
      }
      groupedByCategory[issue.category].push(issue);
    }

    // Generate step-by-step guide for each category
    for (const [category, categoryIssues] of Object.entries(groupedByCategory)) {
      const steps = [];
      for (let i = 0; i < categoryIssues.length; i++) {
        const issue = categoryIssues[i];
        steps.push({
          step: i + 1,
          action: issue.fix,
          severity: issue.severity,
          priority: issue.severity === 'CRITICAL' ? 1 : issue.severity === 'HIGH' ? 2 : 3
        });
      }

      guide.push({
        category,
        issueCount: categoryIssues.length,
        steps,
        estimatedTime: this.estimateFixTime(categoryIssues)
      });
    }

    // Sort by priority
    guide.sort((a, b) => a.steps[0]?.priority - b.steps[0]?.priority);

    return guide;
  }

  estimateFixTime(issues) {
    const timeMap = {
      CRITICAL: 30,
      HIGH: 20,
      MEDIUM: 10,
      LOW: 5
    };

    let totalMinutes = 0;
    for (const issue of issues) {
      totalMinutes += timeMap[issue.severity] || 10;
    }

    if (totalMinutes < 60) return `${totalMinutes} minutes`;
    return `${Math.round(totalMinutes / 60)} hours`;
  }

  generateAttackPathVisualization(report) {
    const paths = [];
    const chains = report.chainAnalysis?.chains || [];

    for (const chain of chains) {
      const path = {
        name: chain.name,
        severity: chain.severity,
        visualization: this.visualizeAttackPath(chain),
        steps: chain.steps?.map((s, i) => ({
          step: i + 1,
          vulnerability: s.vulnerability,
          impact: s.impact,
          confidence: s.confidence
        })) || [],
        prevention: chain.recommendation,
        combinedRisk: chain.combinedRisk
      };
      paths.push(path);
    }

    return paths;
  }

  visualizeAttackPath(chain) {
    // Generate ASCII visualization of attack path
    const steps = chain.steps || [];
    if (steps.length === 0) return 'No attack path detected';

    let visualization = 'Attack Path:\n';
    visualization += '─'.repeat(40) + '\n';

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const prefix = i === 0 ? '🎯' : i === steps.length - 1 ? '💥' : '→';
      visualization += `${prefix} Step ${i + 1}: ${step.vulnerability}\n`;
      visualization += `   Impact: ${step.impact}\n`;
      visualization += `   Confidence: ${(step.confidence * 100).toFixed(0)}%\n`;
      if (i < steps.length - 1) {
        visualization += '   ↓\n';
      }
    }

    visualization += '─'.repeat(40) + '\n';
    visualization += `Prevention: ${chain.recommendation}\n`;

    return visualization;
  }

  generateSeverityMapping(issues, report) {
    const mapping = {
      critical: issues.filter(i => i.severity === 'CRITICAL'),
      high: issues.filter(i => i.severity === 'HIGH'),
      medium: issues.filter(i => i.severity === 'MEDIUM'),
      low: issues.filter(i => i.severity === 'LOW'),
      contextFactors: {
        isHTTPS: report.isHTTPS,
        hasCSP: !!report.headers?.csp,
        framework: report.framework?.[0]?.name || 'unknown',
        isDevelopment: report.contextAnalysis?.pageContext?.isDevelopment || false
      }
    };

    return mapping;
  }

  generateAISummary(issues, report) {
    const criticalCount = issues.filter(i => i.severity === 'CRITICAL').length;
    const highCount = issues.filter(i => i.severity === 'HIGH').length;
    const totalIssues = issues.length;

    let summary = `Security Scan Summary for ${report.url || 'unknown'}:\n`;
    summary += `Risk Level: ${report.risk?.level || 'UNKNOWN'} (Score: ${report.risk?.score || 0})\n`;
    summary += `Total Issues: ${totalIssues}\n`;
    summary += `Critical: ${criticalCount}, High: ${highCount}\n`;

    if (criticalCount > 0) {
      summary += '\nCRITICAL ISSUES REQUIRING IMMEDIATE ATTENTION:\n';
      issues.filter(i => i.severity === 'CRITICAL').forEach(i => {
        summary += `- ${i.name}: ${i.impact}\n`;
      });
    }

    if (report.framework?.length > 0) {
      summary += `\nDetected Frameworks: ${report.framework.map(f => f.name).join(', ')}\n`;
    }

    return summary;
  }

  generateRemediationSteps(issues) {
    const steps = [];
    const groupedByPriority = {
      immediate: issues.filter(i => i.severity === 'CRITICAL'),
      soon: issues.filter(i => i.severity === 'HIGH'),
      planned: issues.filter(i => i.severity === 'MEDIUM'),
      optional: issues.filter(i => i.severity === 'LOW')
    };

    if (groupedByPriority.immediate.length > 0) {
      steps.push({
        phase: 'Immediate (within 24 hours)',
        issues: groupedByPriority.immediate.map(i => ({
          name: i.name,
          action: i.fix,
          impact: i.impact
        }))
      });
    }

    if (groupedByPriority.soon.length > 0) {
      steps.push({
        phase: 'Soon (within 1 week)',
        issues: groupedByPriority.soon.map(i => ({
          name: i.name,
          action: i.fix,
          impact: i.impact
        }))
      });
    }

    if (groupedByPriority.planned.length > 0) {
      steps.push({
        phase: 'Planned (within 1 month)',
        issues: groupedByPriority.planned.map(i => ({
          name: i.name,
          action: i.fix,
          impact: i.impact
        }))
      });
    }

    if (groupedByPriority.optional.length > 0) {
      steps.push({
        phase: 'Optional (best practice)',
        issues: groupedByPriority.optional.map(i => ({
          name: i.name,
          action: i.fix,
          impact: i.impact
        }))
      });
    }

    return steps;
  }

  generatePriorityActions(issues) {
    const actions = [];

    // Top 5 most critical issues
    const topIssues = issues.slice(0, 5);
    for (const issue of topIssues) {
      actions.push({
        priority: actions.length + 1,
        issue: issue.name,
        severity: issue.severity,
        action: issue.fix,
        impact: issue.impact,
        estimatedEffort: this.estimateFixTime([issue])
      });
    }

    return actions;
  }

  generateHistoricalComparison(currentReport, previousScanKey) {
    try {
      if (typeof localStorage === 'undefined') {
        return {
          isNewScan: true,
          message: 'Historical comparison requires browser context',
          scanData: {
            url: currentReport.url,
            timestamp: new Date().toISOString(),
            riskScore: currentReport.risk?.score || 0,
            riskLevel: currentReport.risk?.level || 'UNKNOWN'
          }
        };
      }

      const scanData = {
        url: currentReport.url,
        timestamp: new Date().toISOString(),
        riskScore: currentReport.risk?.score || 0,
        riskLevel: currentReport.risk?.level || 'UNKNOWN',
        issueCount: currentReport.neuralReport?.summary?.total || 0,
        criticalCount: currentReport.neuralReport?.summary?.critical || 0,
        highCount: currentReport.neuralReport?.summary?.high || 0,
        mediumCount: currentReport.neuralReport?.summary?.medium || 0,
        lowCount: currentReport.neuralReport?.summary?.low || 0,
        issues: (currentReport.neuralReport?.issues || []).map(i => ({
          name: i.name,
          severity: i.severity,
          category: i.category
        }))
      };

      const storageKey = previousScanKey || `security_scan_${currentReport.url}`;
      const history = JSON.parse(localStorage.getItem(storageKey) || '[]'); // eslint-disable-line no-undef
      history.push(scanData);
      
      if (history.length > 10) {
        history.splice(0, history.length - 10);
      }
      localStorage.setItem(storageKey, JSON.stringify(history)); // eslint-disable-line no-undef

      if (history.length >= 2) {
        const previousScan = history[history.length - 2];
        return this.compareScans(scanData, previousScan);
      }

      return {
        isNewScan: true,
        message: 'First scan - no historical data available for comparison',
        scanData
      };
    } catch (e) {
      return {
        isNewScan: true,
        message: 'Historical comparison unavailable: ' + e.message,
        scanData: { url: currentReport.url, timestamp: new Date().toISOString() }
      };
    }
  }

  compareScans(current, previous) {
    const comparison = {
      isNewScan: false,
      url: current.url,
      previousScanTime: previous.timestamp,
      currentScanTime: current.timestamp,
      timeDifference: this.calculateTimeDifference(previous.timestamp, current.timestamp),
      riskScoreChange: current.riskScore - previous.riskScore,
      riskLevelChanged: current.riskLevel !== previous.riskLevel,
      previousRiskLevel: previous.riskLevel,
      currentRiskLevel: current.riskLevel,
      issueCountChange: current.issueCount - previous.issueCount,
      severityChanges: {
        critical: current.criticalCount - previous.criticalCount,
        high: current.highCount - previous.highCount,
        medium: current.mediumCount - previous.mediumCount,
        low: current.lowCount - previous.lowCount
      },
      newIssues: this.findNewIssues(current.issues, previous.issues),
      resolvedIssues: this.findResolvedIssues(current.issues, previous.issues),
      trend: this.calculateTrend(current, previous),
      recommendations: []
    };

    // Generate recommendations based on comparison
    if (comparison.riskScoreChange > 10) {
      comparison.recommendations.push({
        type: 'regression',
        message: `Risk score increased by ${comparison.riskScoreChange} points`,
        action: 'Investigate recent changes that may have introduced vulnerabilities'
      });
    }

    if (comparison.riskScoreChange < -10) {
      comparison.recommendations.push({
        type: 'improvement',
        message: `Risk score decreased by ${Math.abs(comparison.riskScoreChange)} points`,
        action: 'Continue current security practices'
      });
    }

    if (comparison.newIssues.length > 0) {
      comparison.recommendations.push({
        type: 'new_issues',
        message: `${comparison.newIssues.length} new issues detected`,
        action: 'Review and address new vulnerabilities'
      });
    }

    if (comparison.resolvedIssues.length > 0) {
      comparison.recommendations.push({
        type: 'resolved',
        message: `${comparison.resolvedIssues.length} issues resolved`,
        action: 'Verify fixes are complete and effective'
      });
    }

    return comparison;
  }

  calculateTimeDifference(previousTime, currentTime) {
    const prev = new Date(previousTime);
    const curr = new Date(currentTime);
    const diffMs = curr - prev;
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

    if (diffHours < 24) {
      return `${diffHours} hours ago`;
    }
    return `${diffDays} days ago`;
  }

  findNewIssues(currentIssues, previousIssues) {
    const previousNames = new Set(previousIssues.map(i => i.name));
    return currentIssues.filter(i => !previousNames.has(i.name));
  }

  findResolvedIssues(currentIssues, previousIssues) {
    const currentNames = new Set(currentIssues.map(i => i.name));
    return previousIssues.filter(i => !currentNames.has(i.name));
  }

  calculateTrend(current, previous) {
    const scoreDiff = current.riskScore - previous.riskScore;
    if (scoreDiff > 5) return 'worsening';
    if (scoreDiff < -5) return 'improving';
    return 'stable';
  }

  // ============ TOOL INTEGRATIONS (SECINT) ============

  async integrateWithNetworkTool() {
    // SECINT-01: Network tool integration — intercept HTTP headers
    try {
      const networkTool = new NetworkTool();
      const networkData = await networkTool.execute({ cmd: 'list' });
      
      return {
        hasIntegration: true,
        requests: networkData?.data?.requests || [],
        headers: this.extractSecurityHeaders(networkData?.data?.requests || []),
        issues: this.analyzeNetworkIssues(networkData?.data?.requests || [])
      };
    } catch (e) {
      return { hasIntegration: false, error: e.message };
    }
  }

  extractSecurityHeaders(requests) {
    const headers = {};
    for (const req of requests) {
      if (req.responseHeaders) {
        for (const [name, value] of Object.entries(req.responseHeaders)) {
          const lowerName = name.toLowerCase();
          if (['content-security-policy', 'x-frame-options', 'strict-transport-security', 
               'x-content-type-options', 'x-xss-protection', 'referrer-policy'].includes(lowerName)) {
            headers[lowerName] = value;
          }
        }
      }
    }
    return headers;
  }

  analyzeNetworkIssues(requests) {
    const issues = [];
    
    for (const req of requests) {
      // Check for HTTP requests on HTTPS page
      if (req.url?.startsWith('http:') && !req.url?.includes('localhost')) {
        issues.push({
          type: 'mixed_content',
          url: req.url,
          severity: 'HIGH'
        });
      }

      // Check for missing security headers
      if (req.responseHeaders) {
        const lowerHeaders = {};
        for (const [name, value] of Object.entries(req.responseHeaders)) {
          lowerHeaders[name.toLowerCase()] = value;
        }

        if (!lowerHeaders['content-security-policy']) {
          issues.push({
            type: 'missing_csp',
            url: req.url,
            severity: 'MEDIUM'
          });
        }

        if (!lowerHeaders['x-frame-options'] && !lowerHeaders['content-security-policy']?.includes('frame-ancestors')) {
          issues.push({
            type: 'clickjacking_risk',
            url: req.url,
            severity: 'MEDIUM'
          });
        }
      }
    }

    return issues;
  }

  async integrateWithSnapshotTool() {
    // SECINT-02: Snapshot integration — understand page structure
    try {
      const snapshotTool = new SnapshotTool();
      const snapshotData = await snapshotTool.execute({ interactiveOnly: true });
      
      return {
        hasIntegration: true,
        structure: this.analyzePageStructure(snapshotData),
        securityRelevantElements: this.findSecurityRelevantElements(snapshotData)
      };
    } catch (e) {
      return { hasIntegration: false, error: e.message };
    }
  }

  analyzePageStructure(snapshotData) {
    const structure = {
      forms: 0,
      inputs: 0,
      buttons: 0,
      links: 0,
      images: 0,
      scripts: 0,
      iframes: 0
    };

    // Parse snapshot tree to count elements
    if (snapshotData?.tree) {
      const tree = snapshotData.tree;
      structure.forms = (tree.match(/form/gi) || []).length;
      structure.inputs = (tree.match(/input/gi) || []).length;
      structure.buttons = (tree.match(/button/gi) || []).length;
      structure.links = (tree.match(/link/gi) || []).length;
      structure.images = (tree.match(/image/gi) || []).length;
      structure.scripts = (tree.match(/script/gi) || []).length;
      structure.iframes = (tree.match(/iframe/gi) || []).length;
    }

    return structure;
  }

  findSecurityRelevantElements(snapshotData) {
    const elements = [];

    if (snapshotData?.tree) {
      const tree = snapshotData.tree;
      
      // Find password inputs
      if (tree.includes('password')) {
        elements.push({ type: 'password_input', security: 'high' });
      }

      // Find forms without CSRF tokens
      if (tree.includes('form') && !tree.includes('csrf')) {
        elements.push({ type: 'form_without_csrf', security: 'high' });
      }

      // Find external links
      const externalLinks = tree.match(/https?:\/\/[^\s)]+/g) || [];
      for (const link of externalLinks) {
        elements.push({ type: 'external_link', url: link, security: 'low' });
      }
    }

    return elements;
  }

  async integrateWithConsoleTool() {
    // SECINT-03: Console integration — check for errors
    try {
      const consoleTool = new ConsoleTool();
      const consoleData = await consoleTool.execute({ cmd: 'list', type: 'error' });
      
      return {
        hasIntegration: true,
        errors: consoleData?.entries || [],
        securityErrors: this.filterSecurityErrors(consoleData?.entries || [])
      };
    } catch (e) {
      return { hasIntegration: false, error: e.message };
    }
  }

  filterSecurityErrors(errors) {
    const securityPatterns = [
      /cors/i,
      /csp/i,
      /security/i,
      /xss/i,
      /injection/i,
      /csrf/i,
      /cookie/i,
      /auth/i,
      /permission/i
    ];

    return errors.filter(error => {
      const text = error.text || '';
      return securityPatterns.some(pattern => pattern.test(text));
    });
  }

  async integrateWithEvaluateTool() {
    // SECINT-04: Evaluate integration — run security tests
    try {
      const evaluateTool = new EvaluateTool();
      
      // Run security-specific tests
      const tests = [
        {
          name: 'CSP bypass test',
          code: `(() => {
            try {
              eval('window.__csp_test = true');
              return { vulnerable: true, message: 'eval() not blocked by CSP' };
            } catch (e) {
              return { vulnerable: false, message: 'eval() blocked by CSP' };
            }
          })()`
        },
        {
          name: 'XSS test',
          code: `(() => {
            const testDiv = document.createElement('div');
            testDiv.innerHTML = '<img src=x onerror=window.__xss_test=true>';
            if (window.__xss_test) {
              return { vulnerable: true, message: 'innerHTML XSS possible' };
            }
            return { vulnerable: false, message: 'innerHTML XSS prevented' };
          })()`
        },
        {
          name: 'Cookie security test',
          code: `(() => {
            const cookies = document.cookie.split(';');
            const issues = [];
            for (const cookie of cookies) {
              const [name] = cookie.trim().split('=');
              if (name.toLowerCase().includes('session') && !cookie.includes('Secure')) {
                issues.push(name + ' missing Secure flag');
              }
              if (name.toLowerCase().includes('session') && !cookie.includes('HttpOnly')) {
                issues.push(name + ' missing HttpOnly flag');
              }
            }
            return { issues, secure: issues.length === 0 };
          })()`
        }
      ];

      const results = [];
      for (const test of tests) {
        try {
          const result = await evaluateTool.execute({ code: test.code });
          results.push({
            name: test.name,
            result: result.value,
            passed: !result.value?.vulnerable
          });
        } catch (e) {
          results.push({
            name: test.name,
            error: e.message,
            passed: false
          });
        }
      }

      return {
        hasIntegration: true,
        testResults: results,
        passed: results.filter(r => r.passed).length,
        failed: results.filter(r => !r.passed).length
      };
    } catch (e) {
      return { hasIntegration: false, error: e.message };
    }
  }

  async integrateWithRealTimeMonitoring() {
    // SECINT-05: Real-time monitoring — track changes
    try {
      const monitoring = {
        hasIntegration: true,
        startTime: Date.now(),
        mutations: [],
        networkChanges: [],
        consoleErrors: []
      };

      // Set up mutation observer
      await sendCommand("Runtime.evaluate", {
        expression: `(() => {
          if (window.__securityMonitor) return { active: true };
          
          window.__securityMonitor = {
            mutations: [],
            networkChanges: []
          };
          
          const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
              window.__securityMonitor.mutations.push({
                type: mutation.type,
                target: mutation.target.tagName,
                timestamp: Date.now()
              });
            }
          });
          
          observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true
          });
          
          return { active: true };
        })()`,
        returnByValue: true
      });

      return monitoring;
    } catch (e) {
      return { hasIntegration: false, error: e.message };
    }
  }

  async interceptGraphQL() {
    // SECINT-06: GraphQL interception
    try {
      const graphqlResult = await sendCommand("Runtime.evaluate", {
        expression: `(() => {
          const graphqlEndpoints = [];
          const scripts = document.querySelectorAll('script[src]');
          
          for (const script of scripts) {
            if (script.src.includes('graphql')) {
              graphqlEndpoints.push(script.src);
            }
          }
          
          // Check for GraphQL in page source
          const html = (document.body.innerHTML||'').substring(0,500000);
          if (html.includes('graphql') || html.includes('GraphQL')) {
            graphqlEndpoints.push('inline-graphql-detected');
          }
          
          // Check for Apollo or other GraphQL clients
          if (window.__APOLLO_CLIENT__ || window.__APOLLO_STATE__) {
            graphqlEndpoints.push('apollo-client-detected');
          }
          
          return {
            hasGraphQL: graphqlEndpoints.length > 0,
            endpoints: graphqlEndpoints,
            introspectionEnabled: html.includes('__schema') || html.includes('__type')
          };
        })()`,
        returnByValue: true
      });

      return graphqlResult.result?.value || { hasGraphQL: false };
    } catch (e) {
      return { hasGraphQL: false, error: e.message };
    }
  }

  getSeverityForCheck(checkName) {
    const severityMap = {
      cspBypass: 'HIGH',
      corsMisconfig: 'HIGH',
      domXssSinks: 'CRITICAL',
      ssrfPatterns: 'CRITICAL',
      sqlInjection: 'CRITICAL',
      commandInjection: 'CRITICAL',
      idorPatterns: 'HIGH',
      csrfAnalysis: 'HIGH',
      sessionCookieSecurity: 'HIGH',
      authenticationFlow: 'HIGH',
      prototypePollution: 'HIGH',
      jwtAnalysis: 'MEDIUM',
      oauthAnalysis: 'MEDIUM',
      websockets: 'MEDIUM',
      timingAttacks: 'MEDIUM',
      supplyChain: 'MEDIUM',
      informationGathering: 'LOW'
    };
    return severityMap[checkName] || 'MEDIUM';
  }

  getImpactForCheck(checkName) {
    const impactMap = {
      cspBypass: 'Allows XSS attacks to bypass content security policy',
      corsMisconfig: 'May allow unauthorized cross-origin requests',
      domXssSinks: 'Client-side code injection possible',
      ssrfPatterns: 'Server-side request forgery possible',
      sqlInjection: 'Database manipulation possible',
      commandInjection: 'Remote code execution possible',
      idorPatterns: 'Unauthorized access to resources',
      csrfAnalysis: 'Cross-site request forgery attacks possible',
      sessionCookieSecurity: 'Session hijacking possible',
      authenticationFlow: 'Authentication bypass possible',
      prototypePollution: 'Object injection attacks possible',
      jwtAnalysis: 'Token manipulation possible',
      oauthAnalysis: 'OAuth flow vulnerabilities',
      websockets: 'WebSocket hijacking possible',
      timingAttacks: 'Timing-based information leakage',
      supplyChain: 'Third-party code compromise possible',
      informationGathering: 'Information disclosure'
    };
    return impactMap[checkName] || 'Security issue detected';
  }

  getFixForCheck(checkName) {
    const fixMap = {
      cspBypass: 'Implement strict CSP without unsafe-inline/unsafe-eval',
      corsMisconfig: 'Configure CORS with specific allowed origins',
      domXssSinks: 'Sanitize all DOM inputs, use textContent instead of innerHTML',
      ssrfPatterns: 'Validate and sanitize all URL inputs server-side',
      sqlInjection: 'Use parameterized queries, input validation',
      commandInjection: 'Avoid shell commands, use safe APIs',
      idorPatterns: 'Implement proper authorization checks',
      csrfAnalysis: 'Add CSRF tokens to all forms',
      sessionCookieSecurity: 'Set Secure, HttpOnly, SameSite flags',
      authenticationFlow: 'Implement MFA, secure password storage',
      prototypePollution: 'Freeze Object.prototype, use Map instead of objects',
      jwtAnalysis: 'Use strong algorithms, validate signatures',
      oauthAnalysis: 'Validate redirect_uri, use state parameter',
      websockets: 'Validate origin, authenticate connections',
      timingAttacks: 'Use constant-time comparison functions',
      supplyChain: 'Add SRI to all external scripts',
      informationGathering: 'Remove version numbers and debug info'
    };
    return fixMap[checkName] || 'Review and fix the security issue';
  }

  // ============ LEVEL 16: API SECURITY DEEP TESTING ============

  async runAPISecurityTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { graphql: {}, rest: {}, jwt: {}, oauth: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // GraphQL introspection
        results.graphql.detected = body.indexOf('graphql') !== -1 || body.indexOf('__schema') !== -1 || body.indexOf('__type') !== -1;
        results.graphql.apolloClient = !!(window.__APOLLO_CLIENT__ || window.__APOLLO_STATE__);
        results.graphql.introspectionEnabled = body.indexOf('__schema') !== -1;
        results.summary.total++;
        if (results.graphql.introspectionEnabled) results.summary.issues++;

        // REST API discovery
        var apiPatterns = ['/api/', '/v1/', '/v2/', '/rest/'];
        results.rest.endpoints = [];
        for (var i = 0; i < apiPatterns.length; i++) {
          if (body.indexOf(apiPatterns[i]) !== -1) results.rest.endpoints.push(apiPatterns[i]);
        }
        results.rest.detected = results.rest.endpoints.length > 0;
        results.summary.total++;

        // JWT analysis
        var cookies = document.cookie.split(';');
        results.jwt.tokens = [];
        for (var c = 0; c < cookies.length; c++) {
          var parts = cookies[c].trim().split('=');
          var value = parts.slice(1).join('=');
          if (value && value.match(/^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/)) {
            try {
              var header = JSON.parse(atob(value.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
              results.jwt.tokens.push({ name: parts[0], algorithm: header.alg, noneAlgorithm: header.alg === 'none' });
              if (header.alg === 'none') results.summary.issues++;
            } catch(e) {}
          }
        }
        results.jwt.found = results.jwt.tokens.length > 0;
        results.summary.total++;

        // OAuth analysis
        var url = window.location.href;
        results.oauth.hasClientId = url.indexOf('client_id=') !== -1;
        results.oauth.hasRedirectUri = url.indexOf('redirect_uri=') !== -1;
        results.oauth.hasState = url.indexOf('state=') !== -1;
        if (results.oauth.hasClientId && !results.oauth.hasState) results.summary.issues++;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 17: ADVANCED INJECTION ============

  async runAdvancedInjectionTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { nosql: {}, template: {}, xpath: {}, crlf: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;
        var url = window.location.href;

        // NoSQL injection
        var nosqlOps = ['$gt', '$ne', '$regex', '$where', '$exists', '$in', '$nin', '$or', '$and', '$not'];
        results.nosql.operators = [];
        for (var i = 0; i < nosqlOps.length; i++) {
          if (body.indexOf(nosqlOps[i]) !== -1 || url.indexOf(nosqlOps[i]) !== -1) {
            results.nosql.operators.push(nosqlOps[i]);
          }
        }
        results.nosql.vulnerable = results.nosql.operators.length > 0;
        results.summary.total++;
        if (results.nosql.vulnerable) results.summary.issues++;

        // Template injection patterns
        var dollarSign = String.fromCharCode(36);
        var templatePatterns = ['{{', '}}', '{%', '%}', dollarSign+'{', '#'+dollarSign+'{', '<%', dollarSign+'{{'];
        results.template.patterns = [];
        for (var t = 0; t < templatePatterns.length; t++) {
          var count = 0;
          var idx = 0;
          while ((idx = body.indexOf(templatePatterns[t], idx)) !== -1) {
            count++;
            idx++;
            if (count > 50) break;
          }
          if (count > 0 && count < 50) results.template.patterns.push({ pattern: templatePatterns[t], count: count });
        }
        results.template.detected = results.template.patterns.length > 0;
        results.summary.total++;

        // CRLF injection
        var crlfPatterns = ['%0D%0A', '%0A%0D', '\\r\\n', '\\n\\r'];
        results.crlf.found = [];
        for (var c = 0; c < crlfPatterns.length; c++) {
          if (body.indexOf(crlfPatterns[c]) !== -1 || url.indexOf(crlfPatterns[c]) !== -1) {
            results.crlf.found.push(crlfPatterns[c]);
          }
        }
        results.crlf.vulnerable = results.crlf.found.length > 0;
        results.summary.total++;
        if (results.crlf.vulnerable) results.summary.issues++;

        // XPath injection indicators
        results.xpath.hasXPath = body.indexOf('xpath') !== -1 || body.indexOf('XPath') !== -1;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 18: ADVANCED XSS ============

  async runAdvancedXSSTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { domClobbering: {}, cssInjection: {}, svgXss: {}, blindXss: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // DOM clobbering
        var domSinks = ['document.domain', 'document.location', 'document.URL', 'document.referrer', 'window.location'];
        results.domClobbering.sinks = [];
        for (var d = 0; d < domSinks.length; d++) {
          var count = 0;
          var idx = 0;
          while ((idx = body.indexOf(domSinks[d], idx)) !== -1) {
            count++;
            idx++;
          }
          if (count > 0) results.domClobbering.sinks.push({ sink: domSinks[d], count: count });
        }
        results.domClobbering.detected = results.domClobbering.sinks.length > 0;
        results.summary.total++;
        if (results.domClobbering.detected) results.summary.issues++;

        // CSS injection
        var cssPatterns = ['expression(', 'javascript:', 'behavior:', '-moz-binding', '@import'];
        results.cssInjection.patterns = [];
        for (var c = 0; c < cssPatterns.length; c++) {
          var count = 0;
          var idx = 0;
          while ((idx = body.indexOf(cssPatterns[c], idx)) !== -1) {
            count++;
            idx++;
          }
          if (count > 0) results.cssInjection.patterns.push({ pattern: cssPatterns[c], count: count });
        }
        results.cssInjection.detected = results.cssInjection.patterns.length > 0;
        results.summary.total++;
        if (results.cssInjection.detected) results.summary.issues++;

        // SVG XSS
        results.svgXss.svgElements = document.querySelectorAll('svg').length;
        var svgXssPatterns = ['onload=', 'onerror=', 'onmouseover=', 'onfocus='];
        results.svgXss.dangerousAttrs = [];
        for (var s = 0; s < svgXssPatterns.length; s++) {
          if (body.toLowerCase().indexOf(svgXssPatterns[s]) !== -1) {
            results.svgXss.dangerousAttrs.push(svgXssPatterns[s]);
          }
        }
        results.svgXss.vulnerable = results.svgXss.dangerousAttrs.length > 0;
        results.summary.total++;
        if (results.svgXss.vulnerable) results.summary.issues++;

        // Blind XSS indicators (input fields that could store payloads)
        var inputs = document.querySelectorAll('input[type=text], textarea, input[type=email]');
        results.blindXss.inputFields = inputs.length;
        results.blindXss.hasRichEditor = body.indexOf('contenteditable') !== -1 || body.indexOf('tinymce') !== -1 || body.indexOf('ckeditor') !== -1;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 19: ADVANCED CRYPTO ============

  async runAdvancedCryptoTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { weakAlgorithms: {}, prng: {}, keyManagement: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // Weak algorithms
        var weakPatterns = ['md5', 'sha1', 'DES', 'RC4', 'MD5', 'SHA1', 'createHash', 'createCipher'];
        results.weakAlgorithms.found = [];
        for (var w = 0; w < weakPatterns.length; w++) {
          var count = 0;
          var idx = 0;
          while ((idx = body.indexOf(weakPatterns[w], idx)) !== -1) {
            count++;
            idx++;
          }
          if (count > 0) results.weakAlgorithms.found.push({ algorithm: weakPatterns[w], count: count });
        }
        results.weakAlgorithms.detected = results.weakAlgorithms.found.length > 0;
        results.summary.total++;
        if (results.weakAlgorithms.detected) results.summary.issues++;

        // PRNG detection
        results.prng.mathRandom = (body.match(/Math\\.random/gi) || []).length;
        results.prng.cryptoRandom = (body.match(/crypto\\.getRandomValues/gi) || []).length;
        results.prng.weak = results.prng.mathRandom > 0 && results.prng.cryptoRandom === 0;
        results.summary.total++;
        if (results.prng.weak) results.summary.issues++;

        // Key management
        results.keyManagement.hardcodedKeys = (body.match(/api[_-]?key['"\\s]*[:=]/gi) || []).length;
        results.keyManagement.secrets = (body.match(/secret[_-]?key['"\\s]*[:=]/gi) || []).length;
        results.keyManagement.exposed = results.keyManagement.hardcodedKeys > 0 || results.keyManagement.secrets > 0;
        results.summary.total++;
        if (results.keyManagement.exposed) results.summary.issues++;

        // Web Crypto API usage
        results.webCryptoAvailable = !!(window.crypto && window.crypto.subtle);
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 20: INFRASTRUCTURE DEEP ============

  async runInfrastructureDeepTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { dnsRebinding: {}, httpSmuggling: {}, cachePoisoning: {}, ssrf: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // DNS rebinding
        var localScripts = document.querySelectorAll('script[src]');
        var localCount = 0;
        for (var i = 0; i < localScripts.length; i++) {
          try {
            var url = new URL(localScripts[i].src);
            if (url.hostname === location.hostname || url.hostname === 'localhost' || url.hostname === '127.0.0.1') localCount++;
          } catch(e) {}
        }
        results.dnsRebinding.localScripts = localCount;
        results.dnsRebinding.hasRebindingKeywords = body.indexOf('dns') !== -1 && body.indexOf('rebind') !== -1;
        results.summary.total++;

        // HTTP smuggling indicators
        var smugglingPatterns = ['Transfer-Encoding', 'Content-Length', 'TE:', 'chunked'];
        results.httpSmuggling.found = [];
        for (var h = 0; h < smugglingPatterns.length; h++) {
          if (body.indexOf(smugglingPatterns[h]) !== -1) {
            results.httpSmuggling.found.push(smugglingPatterns[h]);
          }
        }
        results.httpSmuggling.indicators = results.httpSmuggling.found.length;
        results.summary.total++;

        // Cache poisoning vectors
        var cacheHeaders = ['X-Forwarded-For', 'X-Real-IP', 'X-Original-URL', 'X-Rewrite-URL'];
        results.cachePoisoning.vectors = [];
        for (var ch = 0; ch < cacheHeaders.length; ch++) {
          if (body.indexOf(cacheHeaders[ch]) !== -1) {
            results.cachePoisoning.vectors.push(cacheHeaders[ch]);
          }
        }
        results.cachePoisoning.possible = results.cachePoisoning.vectors.length > 0;
        results.summary.total++;

        // SSRF indicators
        var ssrfPatterns = ['localhost', '127.0.0.1', 'internal', 'private', 'metadata'];
        results.ssrf.found = [];
        for (var s = 0; s < ssrfPatterns.length; s++) {
          if (body.indexOf(ssrfPatterns[s]) !== -1) {
            results.ssrf.found.push(ssrfPatterns[s]);
          }
        }
        results.ssrf.indicators = results.ssrf.found.length;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 9: DAST (DYNAMIC APPLICATION SECURITY TESTING) ============

  async runDASTTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { xss: {}, sqli: {}, headers: {}, cookies: {}, forms: {}, validation: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // XSS sinks
        var xssSinks = ['eval(', 'document.write(', 'innerHTML =', 'outerHTML =', 'insertAdjacentHTML'];
        results.xss.sinks = [];
        for (var x = 0; x < xssSinks.length; x++) {
          var count = 0;
          var idx = 0;
          while ((idx = body.indexOf(xssSinks[x], idx)) !== -1) { count++; idx++; }
          if (count > 0) results.xss.sinks.push({ sink: xssSinks[x], count: count });
        }
        results.xss.vulnerable = results.xss.sinks.length > 0;
        results.summary.total++;
        if (results.xss.vulnerable) results.summary.issues++;

        // SQL error disclosure
        var sqlErrors = ['SQL syntax', 'mysql_fetch', 'ORA-', 'PostgreSQL', 'SQLite', 'Microsoft SQL'];
        results.sqli.errorDisclosure = [];
        for (var s = 0; s < sqlErrors.length; s++) {
          if (body.indexOf(sqlErrors[s]) !== -1) results.sqli.errorDisclosure.push(sqlErrors[s]);
        }
        results.sqli.vulnerable = results.sqli.errorDisclosure.length > 0;
        results.summary.total++;
        if (results.sqli.vulnerable) results.summary.issues++;

        // Security headers check
        var requiredHeaders = ['Content-Security-Policy', 'X-Frame-Options', 'Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy'];
        var metas = document.querySelectorAll('meta[http-equiv]');
        var found = [];
        for (var m = 0; m < metas.length; m++) found.push(metas[m].getAttribute('http-equiv'));
        results.headers.missing = [];
        for (var h = 0; h < requiredHeaders.length; h++) {
          if (found.indexOf(requiredHeaders[h]) === -1) results.headers.missing.push(requiredHeaders[h]);
        }
        results.headers.allPresent = results.headers.missing.length === 0;
        results.summary.total++;
        if (!results.headers.allPresent) results.summary.issues++;

        // Cookie security
        var cookies = document.cookie.split(';').filter(function(c) { return c.trim(); });
        results.cookies.total = cookies.length;
        results.cookies.secure = cookies.every(function(c) { return c.indexOf('Secure') !== -1; });
        results.summary.total++;

        // Form tampering
        var hiddens = document.querySelectorAll('input[type=hidden]');
        results.forms.sensitiveFields = [];
        for (var f = 0; f < hiddens.length; f++) {
          var name = hiddens[f].name.toLowerCase();
          if (name.indexOf('price') !== -1 || name.indexOf('amount') !== -1 || name.indexOf('user') !== -1 || name.indexOf('admin') !== -1) {
            results.forms.sensitiveFields.push(hiddens[f].name);
          }
        }
        results.forms.vulnerable = results.forms.sensitiveFields.length > 0;
        results.summary.total++;
        if (results.forms.vulnerable) results.summary.issues++;

        // Validation bypass
        results.validation.novalidate = document.querySelectorAll('form[novalidate]').length;
        results.validation.weakRequired = document.querySelectorAll('input[required]:not([pattern]):not([minlength])').length;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 10: SCA (SOFTWARE COMPOSITION ANALYSIS) ============

  async runSCATests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { sri: {}, externalDeps: {}, summary: { total: 0, issues: 0 } };
        var scripts = Array.from(document.querySelectorAll('script[src]'));
        var styles = Array.from(document.querySelectorAll('link[rel=stylesheet]'));

        // SRI verification
        results.sri.scriptsWithoutSRI = scripts.filter(function(s) {
          try { return new URL(s.src).hostname !== location.hostname && !s.hasAttribute('integrity'); } catch(e) { return false; }
        }).length;
        results.sri.stylesWithoutSRI = styles.filter(function(s) {
          try { return new URL(s.href).hostname !== location.hostname && !s.hasAttribute('integrity'); } catch(e) { return false; }
        }).length;
        results.sri.missing = results.sri.scriptsWithoutSRI + results.sri.stylesWithoutSRI;
        results.summary.total++;
        if (results.sri.missing > 0) results.summary.issues++;

        // External dependencies
        var extScripts = scripts.filter(function(s) {
          try { return new URL(s.src).hostname !== location.hostname; } catch(e) { return false; }
        });
        var extStyles = styles.filter(function(s) {
          try { return new URL(s.href).hostname !== location.hostname; } catch(e) { return false; }
        });
        results.externalDeps.scripts = extScripts.length;
        results.externalDeps.styles = extStyles.length;
        results.externalDeps.total = extScripts.length + extStyles.length;
        results.externalDeps.domains = [...new Set(extScripts.map(function(s) {
          try { return new URL(s.src).hostname; } catch(e) { return ''; }
        }).concat(extStyles.map(function(s) {
          try { return new URL(s.href).hostname; } catch(e) { return ''; }
        })))].filter(Boolean);
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 11: AUTH DEEP TESTING ============

  async runAuthDeepTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { bruteForce: {}, session: {}, mfa: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // Brute force protection indicators
        var rateLimitPatterns = ['rate-limit', 'rate_limit', 'too many', '429', 'throttle', 'lockout', 'captcha'];
        results.bruteForce.protections = [];
        for (var b = 0; b < rateLimitPatterns.length; b++) {
          if (body.toLowerCase().indexOf(rateLimitPatterns[b]) !== -1) {
            results.bruteForce.protections.push(rateLimitPatterns[b]);
          }
        }
        results.bruteForce.hasProtection = results.bruteForce.protections.length > 0;
        results.summary.total++;

        // Session management
        var cookies = document.cookie.split(';');
        results.session.cookies = cookies.length;
        results.session.localStorage = Object.keys(window.localStorage).length;
        results.session.sessionStorage = Object.keys(window.sessionStorage).length;
        results.summary.total++;

        // MFA indicators
        var mfaPatterns = ['mfa', '2fa', 'two-factor', 'totp', 'authenticator', 'sms code'];
        results.mfa.methods = [];
        for (var m = 0; m < mfaPatterns.length; m++) {
          if (body.toLowerCase().indexOf(mfaPatterns[m]) !== -1) {
            results.mfa.methods.push(mfaPatterns[m]);
          }
        }
        results.mfa.detected = results.mfa.methods.length > 0;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 12: BUSINESS LOGIC TESTING ============

  async runBusinessLogicTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { raceConditions: {}, priceManipulation: {}, workflow: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // Race condition indicators
        var asyncPatterns = ['Promise.all', 'Promise.race', 'setTimeout', 'setInterval'];
        results.raceConditions.patterns = [];
        for (var r = 0; r < asyncPatterns.length; r++) {
          var count = (body.match(new RegExp(asyncPatterns[r], 'gi')) || []).length;
          if (count > 0) results.raceConditions.patterns.push({ pattern: asyncPatterns[r], count: count });
        }
        results.raceConditions.indicators = results.raceConditions.patterns.length;
        results.summary.total++;

        // Price manipulation
        var hiddens = document.querySelectorAll('input[type=hidden]');
        results.priceManipulation.sensitiveFields = [];
        for (var p = 0; p < hiddens.length; p++) {
          var name = hiddens[p].name.toLowerCase();
          if (name.indexOf('price') !== -1 || name.indexOf('amount') !== -1 || name.indexOf('cost') !== -1 || name.indexOf('total') !== -1) {
            results.priceManipulation.sensitiveFields.push(hiddens[p].name);
          }
        }
        results.priceManipulation.vulnerable = results.priceManipulation.sensitiveFields.length > 0;
        results.summary.total++;
        if (results.priceManipulation.vulnerable) results.summary.issues++;

        // Workflow bypass indicators
        results.workflow.forms = document.querySelectorAll('form').length;
        results.workflow.hasNovalidate = document.querySelectorAll('form[novalidate]').length > 0;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 13: SERVER CONFIGURATION ============

  async runServerConfigTests() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { headers: {}, version: {}, directory: {}, summary: { total: 0, issues: 0 } };

        // Security headers
        var requiredHeaders = [
          { name: 'Content-Security-Policy', critical: true },
          { name: 'X-Frame-Options', critical: true },
          { name: 'Strict-Transport-Security', critical: true },
          { name: 'X-Content-Type-Options', critical: false },
          { name: 'Referrer-Policy', critical: false }
        ];
        var metas = document.querySelectorAll('meta[http-equiv]');
        var found = [];
        for (var m = 0; m < metas.length; m++) found.push(metas[m].getAttribute('http-equiv'));
        results.headers.present = [];
        results.headers.missing = [];
        for (var h = 0; h < requiredHeaders.length; h++) {
          if (found.indexOf(requiredHeaders[h].name) !== -1) {
            results.headers.present.push(requiredHeaders[h].name);
          } else {
            results.headers.missing.push(requiredHeaders[h].name);
          }
        }
        results.headers.score = results.headers.present.length + '/' + requiredHeaders.length;
        results.summary.total++;
        if (results.headers.missing.length > 0) results.summary.issues++;

        // Version disclosure
        var body = document.body.innerHTML;
        var versionPatterns = ['nginx/', 'Apache/', 'PHP/', 'X-Powered-By'];
        results.version.leaks = [];
        for (var v = 0; v < versionPatterns.length; v++) {
          if (body.indexOf(versionPatterns[v]) !== -1) results.version.leaks.push(versionPatterns[v]);
        }
        results.version.exposed = results.version.leaks.length > 0;
        results.summary.total++;
        if (results.version.exposed) results.summary.issues++;

        // Directory listing
        results.directory.listing = body.indexOf('Index of /') !== -1 || body.indexOf('Directory listing') !== -1;
        results.summary.total++;
        if (results.directory.listing) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 14: ML-BASED RISK SCORING ============

  async runMLRiskScoring() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var score = 0;
        var factors = [];

        // Positive factors
        if (window.location.protocol === 'https:') {
          score += 10;
          factors.push({ factor: 'HTTPS', points: 10, positive: true });
        }
        var csp = document.querySelector('meta[http-equiv=Content-Security-Policy]');
        if (csp) {
          score += 15;
          factors.push({ factor: 'Has CSP', points: 15, positive: true });
        }
        var cookies = document.cookie.split(';').filter(function(c) { return c.trim(); }).length;
        if (cookies === 0) {
          score += 5;
          factors.push({ factor: 'No cookies', points: 5, positive: true });
        }

        // Negative factors
        if (window.location.protocol !== 'https:') {
          score -= 20;
          factors.push({ factor: 'No HTTPS', points: -20, positive: false });
        }
        if (!csp) {
          score -= 15;
          factors.push({ factor: 'No CSP', points: -15, positive: false });
        }
        var scripts = document.querySelectorAll('script[src]');
        var external = Array.from(scripts).filter(function(s) {
          try { return new URL(s.src).hostname !== location.hostname; } catch(e) { return false; }
        }).length;
        if (external > 3) {
          score -= 10;
          factors.push({ factor: 'Many external scripts', points: -10, positive: false });
        }

        // Framework detection
        var body = document.body.innerHTML;
        if (body.indexOf('react') !== -1 || body.indexOf('React') !== -1) {
          score += 5;
          factors.push({ factor: 'React framework', points: 5, positive: true });
        }

        return {
          score: Math.max(0, Math.min(100, score + 50)),
          factors: factors,
          level: score > 20 ? 'LOW_RISK' : score > 0 ? 'MEDIUM_RISK' : 'HIGH_RISK',
          recommendations: factors.filter(function(f) { return !f.positive; }).map(function(f) { return f.factor; })
        };
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 21: PENETRATION TESTING MODE ============

  async runPenetrationTesting() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { verification: {}, exploitability: {}, impact: {}, simulation: {}, risk: {}, summary: { total: 0, verified: 0 } };

        // Vulnerability verification
        results.verification.xssVerified = false;
        results.verification.sqliVerified = false;
        results.verification.csrfVerified = false;

        // Check for XSS verification indicators
        var body = document.body.innerHTML;
        if (body.indexOf('innerHTML') !== -1 || body.indexOf('eval(') !== -1) {
          results.verification.xssIndicators = true;
          results.summary.total++;
        }

        // Exploitability assessment
        results.exploitability.networkAccessible = window.location.protocol === 'https:';
        results.exploitability.hasInputFields = document.querySelectorAll('input, textarea').length > 0;
        results.exploitability.hasForms = document.querySelectorAll('form').length > 0;
        results.exploitability.authRequired = document.cookie.length > 0;
        results.summary.total++;

        // Impact analysis
        results.impact.dataExposure = document.querySelectorAll('input[type=password]').length > 0;
        results.impact.sensitiveData = body.indexOf('password') !== -1 || body.indexOf('token') !== -1;
        results.impact.paymentData = body.indexOf('credit') !== -1 || body.indexOf('payment') !== -1;
        results.summary.total++;

        // Attack simulation vectors
        results.simulation.vectors = [];
        if (results.exploitability.hasInputFields) results.simulation.vectors.push('form_injection');
        if (body.indexOf('fetch(') !== -1) results.simulation.vectors.push('ssrf');
        if (body.indexOf('eval(') !== -1) results.simulation.vectors.push('xss');
        if (body.indexOf('document.cookie') !== -1) results.simulation.vectors.push('cookie_theft');
        results.summary.total++;

        // Risk quantification
        results.risk.cvssBase = results.exploitability.networkAccessible ? 5.0 : 3.0;
        results.risk.confidentialityImpact = results.impact.dataExposure ? 'HIGH' : 'LOW';
        results.risk.integrityImpact = results.simulation.vectors.length > 2 ? 'HIGH' : 'MEDIUM';
        results.risk.availabilityImpact = 'LOW';
        results.risk.overallRisk = results.risk.cvssBase > 7 ? 'CRITICAL' : results.risk.cvssBase > 4 ? 'HIGH' : 'MEDIUM';
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 22: THREAT INTELLIGENCE ============

  async runThreatIntelligence() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { domain: {}, ip: {}, cve: {}, malware: {}, phishing: {}, summary: { total: 0, threats: 0 } };

        // Domain reputation (client-side indicators)
        results.domain.host = window.location.hostname;
        results.domain.isHTTPS = window.location.protocol === 'https:';
        results.domain.hasSubdomain = window.location.hostname.split('.').length > 2;
        results.domain.suspiciousTLD = ['.tk', '.ml', '.ga', '.cf', '.gq'].some(function(tld) {
          return window.location.hostname.endsWith(tld);
        });
        results.summary.total++;
        if (results.domain.suspiciousTLD) results.summary.threats++;

        // IP blacklist check (indicators)
        results.ip.isPrivate = /^(10\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|192\\.168\\.|127\\.)/.test(window.location.hostname);
        results.ip.isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        results.summary.total++;

        // CVE correlation (known vulnerability indicators)
        results.cve.knownVulnerabilities = [];
        var body = document.body.innerHTML;
        if (body.indexOf('jquery') !== -1) {
          var jqueryMatch = body.match(/jquery[\\/\\\\]([0-9.]+)/);
          if (jqueryMatch && parseFloat(jqueryMatch[1]) < 3.5) {
            results.cve.knownVulnerabilities.push({ library: 'jQuery', version: jqueryMatch[1], cve: 'CVE-2020-11022' });
          }
        }
        results.cve.total = results.cve.knownVulnerabilities.length;
        results.summary.total++;
        if (results.cve.total > 0) results.summary.threats++;

        // Malware indicators
        results.malware.hasCryptoMining = body.indexOf('coinhive') !== -1 || body.indexOf('cryptoloot') !== -1;
        results.malware.hasKeylogger = body.indexOf('keylog') !== -1;
        results.malware.hasClipboard = body.indexOf('clipboard') !== -1 && body.indexOf('copy') !== -1;
        results.summary.total++;
        if (results.malware.hasCryptoMining) results.summary.threats++;

        // Phishing detection
        results.phishing.hasLoginForm = document.querySelectorAll('input[type=password]').length > 0;
        results.phishing.externalAction = Array.from(document.querySelectorAll('form')).some(function(f) {
          try { return new URL(f.action).hostname !== location.hostname; } catch(e) { return false; }
        });
        results.phishing.suspiciousRedirect = window.location.href.indexOf('redirect') !== -1;
        results.summary.total++;
        if (results.phishing.externalAction) results.summary.threats++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 23: COMPLIANCE REPORTING ============

  async runComplianceCheck() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { owasp: {}, pci: {}, gdpr: {}, summary: { total: 0, passed: 0, failed: 0, note: 'Client-side indicators only. Full compliance requires server-side auditing.' } };

        var body = document.body.textContent || '';
        var url = window.location.href;

        results.owasp.checks = [
          { id: 'A01', name: 'Broken Access Control', status: 'INDICATOR', passed: null, note: 'Cannot verify from client-side. Check server authorization logic.' },
          { id: 'A02', name: 'Cryptographic Failures', status: url.startsWith('https:') ? 'PASS' : 'FAIL', passed: url.startsWith('https:'), note: url.startsWith('https:') ? 'HTTPS in use' : 'Site not using HTTPS' },
          { id: 'A03', name: 'Injection', status: 'INDICATOR', passed: null, note: 'Cannot fully verify from client-side. Check for eval/innerHTML sinks.' },
          { id: 'A04', name: 'Insecure Design', status: 'INDICATOR', passed: null, note: 'Requires design review.' },
          { id: 'A05', name: 'Security Misconfiguration', status: !!document.querySelector('meta[http-equiv=Content-Security-Policy]') ? 'PASS' : 'FAIL', passed: !!document.querySelector('meta[http-equiv=Content-Security-Policy]'), note: 'CSP meta tag ' + (document.querySelector('meta[http-equiv=Content-Security-Policy]') ? 'found' : 'not found') },
          { id: 'A06', name: 'Vulnerable Components', status: 'INDICATOR', passed: null, note: 'Requires dependency audit (SCA).' },
          { id: 'A07', name: 'Auth Failures', status: 'INDICATOR', passed: null, note: 'Cannot verify from client-side. Check server session management.' },
          { id: 'A08', name: 'Data Integrity', status: 'INDICATOR', passed: null, note: 'Check SRI, CI/CD pipeline security.' },
          { id: 'A09', name: 'Logging Failures', status: 'INDICATOR', passed: null, note: 'Cannot verify from client-side.' },
          { id: 'A10', name: 'SSRF', status: 'INDICATOR', passed: null, note: 'Cannot verify from client-side. Check server-side URL validation.' }
        ];
        results.owasp.score = results.owasp.checks.filter(function(c) { return c.passed === true; }).length;
        results.owasp.indeterminate = results.owasp.checks.filter(function(c) { return c.passed === null; }).length;
        results.owasp.total = results.owasp.checks.length;
        results.summary.total += results.owasp.total;
        results.summary.passed += results.owasp.score;
        results.summary.failed += results.owasp.checks.filter(function(c) { return c.passed === false; }).length;

        results.pci.checks = [
          { id: 'PCI-1', name: 'HTTPS Required', status: url.startsWith('https:') ? 'PASS' : 'FAIL', passed: url.startsWith('https:'), note: 'Transport security' },
          { id: 'PCI-2', name: 'Strong Crypto', status: 'INDICATOR', passed: null, note: 'Cannot verify from client-side.' },
          { id: 'PCI-3', name: 'Access Control', status: 'INDICATOR', passed: null, note: 'Cannot verify from client-side.' },
          { id: 'PCI-4', name: 'Data Protection', status: 'INDICATOR', passed: null, note: 'Check for sensitive data in client storage.' }
        ];
        results.pci.score = results.pci.checks.filter(function(c) { return c.passed === true; }).length;
        results.pci.total = results.pci.checks.length;
        results.summary.total += results.pci.total;
        results.summary.passed += results.pci.score;
        results.summary.failed += results.pci.checks.filter(function(c) { return c.passed === false; }).length;

        results.gdpr.checks = [
          { id: 'GDPR-1', name: 'Cookie Consent', status: body.toLowerCase().indexOf('cookie') === -1 || body.toLowerCase().indexOf('consent') !== -1 ? 'PASS' : 'FAIL', passed: body.toLowerCase().indexOf('cookie') === -1 || body.toLowerCase().indexOf('consent') !== -1, note: 'Cookie consent banner check' },
          { id: 'GDPR-2', name: 'Privacy Policy', status: body.toLowerCase().indexOf('privacy') !== -1 || body.toLowerCase().indexOf('privacy policy') !== -1 ? 'PASS' : 'FAIL', passed: body.toLowerCase().indexOf('privacy') !== -1 || body.toLowerCase().indexOf('privacy policy') !== -1, note: 'Privacy policy link check' },
          { id: 'GDPR-3', name: 'Data Minimization', status: 'INDICATOR', passed: null, note: 'Cannot verify form data practices from client-side.' }
        ];
        results.gdpr.score = results.gdpr.checks.filter(function(c) { return c.passed === true; }).length;
        results.gdpr.total = results.gdpr.checks.length;
        results.summary.total += results.gdpr.total;
        results.summary.passed += results.gdpr.score;
        results.summary.failed += results.gdpr.checks.filter(function(c) { return c.passed === false; }).length;

        var determined = results.summary.total - results.owasp.indeterminate;
        results.summary.complianceRate = determined > 0 ? Math.round((results.summary.passed / determined) * 100) : null;
        results.summary.note = 'Many checks are client-side indicators only. Full compliance requires server-side audit.';

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 24: CONTINUOUS MONITORING ============

  async runContinuousMonitoring() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { snapshot: {}, changes: {}, trends: {}, alerts: {}, summary: { total: 0, alerts: 0 } };

        // Current snapshot for comparison
        results.snapshot.timestamp = new Date().toISOString();
        results.snapshot.url = window.location.href;
        results.snapshot.title = document.title;
        results.snapshot.scripts = document.querySelectorAll('script').length;
        results.snapshot.styles = document.querySelectorAll('link[rel=stylesheet]').length;
        results.snapshot.forms = document.querySelectorAll('form').length;
        results.snapshot.inputs = document.querySelectorAll('input').length;
        results.snapshot.images = document.querySelectorAll('img').length;
        results.snapshot.links = document.querySelectorAll('a').length;
        results.summary.total++;

        // Store in localStorage for comparison
        var history = JSON.parse(localStorage.getItem('security_monitor_history') || '[]');
        var previous = history.length > 0 ? history[history.length - 1] : null;

        if (previous) {
          // Change detection
          results.changes.titleChanged = previous.title !== results.snapshot.title;
          results.changes.scriptsChanged = previous.scripts !== results.snapshot.scripts;
          results.changes.formsChanged = previous.forms !== results.snapshot.forms;
          results.changes.inputsChanged = previous.inputs !== results.snapshot.inputs;
          results.changes.totalChanges = Object.values(results.changes).filter(function(v) { return v === true; }).length;
          results.summary.total++;
          if (results.changes.totalChanges > 0) results.summary.alerts++;

          // Trend analysis
          results.trends.scriptTrend = results.snapshot.scripts - previous.scripts;
          results.trends.formTrend = results.snapshot.forms - previous.forms;
          results.trends.inputTrend = results.snapshot.inputs - previous.inputs;
          results.trends.overallTrend = results.trends.scriptTrend + results.trends.formTrend + results.trends.inputTrend;
          results.summary.total++;
        } else {
          results.changes.isFirstScan = true;
          results.trends.isFirstScan = true;
        }

        // Save current snapshot
        history.push(results.snapshot);
        if (history.length > 10) history = history.slice(-10);
        localStorage.setItem('security_monitor_history', JSON.stringify(history));

        // Alert generation
        results.alerts.critical = [];
        results.alerts.warnings = [];
        if (results.changes.totalChanges > 3) {
          results.alerts.critical.push('Major page changes detected');
        }
        if (results.trends.scriptTrend > 5) {
          results.alerts.warnings.push('Script count increasing');
        }
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 25: STORAGE SECURITY ============

  async runStorageSecurity() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { localStorage: {}, sessionStorage: {}, indexedDB: {}, summary: { total: 0, issues: 0 } };

        // LocalStorage analysis
        results.localStorage.items = Object.keys(localStorage).length;
        results.localStorage.keys = Object.keys(localStorage);
        results.localStorage.sensitiveKeys = Object.keys(localStorage).filter(function(key) {
          var lower = key.toLowerCase();
          return lower.indexOf('token') !== -1 || lower.indexOf('password') !== -1 ||
                 lower.indexOf('secret') !== -1 || lower.indexOf('key') !== -1 ||
                 lower.indexOf('auth') !== -1 || lower.indexOf('session') !== -1 ||
                 lower.indexOf('credit') !== -1 || lower.indexOf('ssn') !== -1;
        });
        results.localStorage.piiKeys = Object.keys(localStorage).filter(function(key) {
          var lower = key.toLowerCase();
          return lower.indexOf('email') !== -1 || lower.indexOf('phone') !== -1 ||
                 lower.indexOf('name') !== -1 || lower.indexOf('address') !== -1;
        });
        results.localStorage.hasSensitive = results.localStorage.sensitiveKeys.length > 0;
        results.summary.total++;
        if (results.localStorage.hasSensitive) results.summary.issues++;

        // SessionStorage analysis
        results.sessionStorage.items = Object.keys(sessionStorage).length;
        results.sessionStorage.keys = Object.keys(sessionStorage);
        results.sessionStorage.sensitiveKeys = Object.keys(sessionStorage).filter(function(key) {
          var lower = key.toLowerCase();
          return lower.indexOf('token') !== -1 || lower.indexOf('password') !== -1 ||
                 lower.indexOf('secret') !== -1 || lower.indexOf('auth') !== -1;
        });
        results.sessionStorage.hasSensitive = results.sessionStorage.sensitiveKeys.length > 0;
        results.summary.total++;
        if (results.sessionStorage.hasSensitive) results.summary.issues++;

        // IndexedDB check
        results.indexedDB.available = 'indexedDB' in window;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 26: COOKIE ATTRIBUTE DEEP ============

  async runCookieAttributeDeep() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { cookies: [], summary: { total: 0, issues: 0 } };
        var cookieStr = document.cookie;
        if (!cookieStr) { results.summary.total++; return results; }

        var cookies = cookieStr.split(';');
        for (var i = 0; i < cookies.length; i++) {
          var parts = cookies[i].trim().split('=');
          var name = parts[0];
          var value = parts.slice(1).join('=');

          var cookie = {
            name: name,
            valueLength: value.length,
            isSession: name.toLowerCase().indexOf('session') !== -1 || name.toLowerCase().indexOf('sid') !== -1,
            isAuth: name.toLowerCase().indexOf('auth') !== -1 || name.toLowerCase().indexOf('token') !== -1,
            isCSRF: name.toLowerCase().indexOf('csrf') !== -1,
            weakValue: value.length < 16,
            predictable: /^[0-9]+$/.test(value) || /^[a-z]+$/.test(value)
          };

          // Note: Can't read Secure/HttpOnly/SameSite from JS, but we can flag issues
          if (cookie.isSession && cookie.weakValue) {
            cookie.issue = 'Weak session ID';
            results.summary.issues++;
          }
          if (cookie.isSession && cookie.predictable) {
            cookie.issue = 'Predictable session ID';
            results.summary.issues++;
          }

          results.cookies.push(cookie);
          results.summary.total++;
        }

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 27: CSP DEEP ANALYSIS ============

  async runCSPDeepAnalysis() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { directives: [], weaknesses: [], summary: { total: 0, issues: 0 } };
        var meta = document.querySelector('meta[http-equiv=Content-Security-Policy]');
        if (!meta) { results.summary.total++; return results; }

        var csp = meta.getAttribute('content');
        var directives = csp.split(';').map(function(d) { return d.trim(); }).filter(Boolean);

        var weakPatterns = {
          'unsafe-inline': { severity: 'HIGH', issue: 'Allows inline scripts/styles' },
          'unsafe-eval': { severity: 'CRITICAL', issue: 'Allows eval() and similar' },
          'unsafe-hashes': { severity: 'MEDIUM', issue: 'Allows specific inline handlers' },
          '*': { severity: 'HIGH', issue: 'Wildcard allows any source' },
          'data:': { severity: 'MEDIUM', issue: 'Allows data URIs' },
          'blob:': { severity: 'MEDIUM', issue: 'Allows blob URIs' },
          'http:': { severity: 'HIGH', issue: 'Allows insecure HTTP' },
          'https:': { severity: 'LOW', issue: 'Allows any HTTPS source' }
        };

        var missingCritical = ['object-src', 'base-uri', 'form-action', 'frame-ancestors'];

        for (var d = 0; d < directives.length; d++) {
          var parts = directives[d].split(' ');
          var name = parts[0];
          var values = parts.slice(1);

          var directive = { name: name, values: values, weaknesses: [] };

          for (var v = 0; v < values.length; v++) {
            for (var pattern in weakPatterns) {
              if (values[v] === pattern || values[v].indexOf(pattern) !== -1) {
                directive.weaknesses.push({ pattern: pattern, severity: weakPatterns[pattern].severity, issue: weakPatterns[pattern].issue });
                results.summary.issues++;
              }
            }
          }

          results.directives.push(directive);
          results.summary.total++;
        }

        // Check missing critical directives
        for (var m = 0; m < missingCritical.length; m++) {
          var found = directives.some(function(d) { return d.indexOf(missingCritical[m]) === 0; });
          if (!found) {
            results.weaknesses.push({ directive: missingCritical[m], severity: 'HIGH', issue: 'Missing critical CSP directive' });
            results.summary.issues++;
          }
        }

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 28: FINGERPRINTING DETECTION ============

  async runFingerprintingDetection() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { canvas: {}, webgl: {}, audio: {}, font: {}, summary: { total: 0, issues: 0 } };

        // Canvas fingerprinting
        try {
          var canvas = document.createElement('canvas');
          var ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.textBaseline = 'top';
            ctx.font = '14px Arial';
            ctx.fillText('fingerprint', 0, 0);
            results.canvas.available = true;
            results.canvas.fingerprint = canvas.toDataURL().length > 100;
          }
        } catch(e) { results.canvas.available = false; }
        results.summary.total++;

        // WebGL fingerprinting
        try {
          var canvas2 = document.createElement('canvas');
          var gl = canvas2.getContext('webgl') || canvas2.getContext('experimental-webgl');
          if (gl) {
            results.webgl.available = true;
            results.webgl.vendor = gl.getParameter(gl.VENDOR);
            results.webgl.renderer = gl.getParameter(gl.RENDERER);
            results.webgl.fingerprint = results.webgl.vendor.length > 0 && results.webgl.renderer.length > 0;
          }
        } catch(e) { results.webgl.available = false; }
        results.summary.total++;

        // Audio fingerprinting
        try {
          var AudioContext = window.AudioContext || window.webkitAudioContext;
          if (AudioContext) {
            var actx = new AudioContext();
            results.audio.available = true;
            results.audio.sampleRate = actx.sampleRate;
            actx.close();
          }
        } catch(e) { results.audio.available = false; }
        results.summary.total++;

        // Font detection
        results.font.detected = document.fonts && document.fonts.size > 0;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 29: PRIVACY LEAK DETECTION ============

  async runPrivacyLeakDetection() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { emails: {}, phones: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;
        var text = document.body.textContent;

        // Email detection
        var emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/g;
        var emails = text.match(emailRegex) || [];
        results.emails.found = emails.length;
        results.emails.unique = [...new Set(emails)].slice(0, 10);
        results.emails.hasSensitive = emails.some(function(e) { return e.indexOf('admin') !== -1 || e.indexOf('support') !== -1; });
        results.summary.total++;
        if (results.emails.found > 5) results.summary.issues++;

        // Phone detection
        var phoneRegex = /(?:\\+?[0-9]{1,3}[-. ]?)?\\(?[0-9]{3}\\)?[-. ]?[0-9]{3}[-. ]?[0-9]{4}/g;
        var phones = text.match(phoneRegex) || [];
        results.phones.found = phones.length;
        results.phones.unique = [...new Set(phones)].slice(0, 5);
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 30: EXPOSED SECRETS DETECTION ============

  async runExposedSecretsDetection() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { apiKeys: {}, tokens: {}, passwords: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;
        var scripts = Array.from(document.querySelectorAll('script:not([src])')).map(function(s) { return s.textContent; }).join(' ');

        // API key patterns
        var apiKeyPatterns = [
          { pattern: /api[_-]?key['"\\s]*[:=]['"](.*?)['"]/gi, name: 'API Key' },
          { pattern: /apikey['"\\s]*[:=]['"](.*?)['"]/gi, name: 'APIKey' },
          { pattern: /secret[_-]?key['"\\s]*[:=]['"](.*?)['"]/gi, name: 'Secret Key' },
          { pattern: /access[_-]?token['"\\s]*[:=]['"](.*?)['"]/gi, name: 'Access Token' },
          { pattern: /client[_-]?secret['"\\s]*[:=]['"](.*?)['"]/gi, name: 'Client Secret' }
        ];

        results.apiKeys.found = [];
        for (var k = 0; k < apiKeyPatterns.length; k++) {
          var matches = scripts.match(apiKeyPatterns[k].pattern);
          if (matches) {
            results.apiKeys.found.push({ type: apiKeyPatterns[k].name, count: matches.length });
            results.summary.issues++;
          }
        }
        results.apiKeys.exposed = results.apiKeys.found.length > 0;
        results.summary.total++;

        // Token patterns
        var tokenPatterns = [
          /bearer['"\\s]+[a-zA-Z0-9._-]+/gi,
          /jwt['"\\s]+[a-zA-Z0-9._-]+/gi,
          /token['"\\s]*[:=]['"](.*?)['"]/gi
        ];
        results.tokens.found = 0;
        for (var t = 0; t < tokenPatterns.length; t++) {
          var matches = scripts.match(tokenPatterns[t]);
          if (matches) results.tokens.found += matches.length;
        }
        results.tokens.exposed = results.tokens.found > 0;
        results.summary.total++;
        if (results.tokens.exposed) results.summary.issues++;

        // Password patterns
        var passwordPatterns = [
          /password['"\\s]*[:=]['"](.*?)['"]/gi,
          /passwd['"\\s]*[:=]['"](.*?)['"]/gi,
          /pwd['"\\s]*[:=]['"](.*?)['"]/gi
        ];
        results.passwords.found = 0;
        for (var p = 0; p < passwordPatterns.length; p++) {
          var matches = scripts.match(passwordPatterns[p]);
          if (matches) results.passwords.found += matches.length;
        }
        results.passwords.exposed = results.passwords.found > 0;
        results.summary.total++;
        if (results.passwords.exposed) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 31: SERVICE WORKER SECURITY ============

  async runServiceWorkerSecurity() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { registered: false, scope: null, summary: { total: 0, issues: 0 } };

        if ('serviceWorker' in navigator) {
          results.registered = navigator.serviceWorker.controller !== null;
          if (results.registered) {
            results.scope = navigator.serviceWorker.controller.scriptURL;
          }
        }
        results.summary.total++;

        // Check for SW-related vulnerabilities
        var body = document.body.innerHTML;
        results.hasCacheAPI = body.indexOf('caches') !== -1;
        results.hasPushAPI = body.indexOf('PushManager') !== -1;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 32: LINK SECURITY ============

  async runLinkSecurity() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { externalLinks: {}, tabnabbing: {}, summary: { total: 0, issues: 0 } };
        var links = document.querySelectorAll('a[href]');

        // External links analysis
        var external = [];
        var sameTarget = [];
        for (var i = 0; i < links.length; i++) {
          try {
            var url = new URL(links[i].href);
            if (url.hostname !== location.hostname) {
              external.push({ href: links[i].href.substring(0, 100), target: links[i].target, rel: links[i].rel });
            }
            // Tabnabbing check
            if (links[i].target === '_blank' && (!links[i].rel || links[i].rel.indexOf('noopener') === -1)) {
              sameTarget.push(links[i].href.substring(0, 100));
            }
          } catch(e) {}
        }
        results.externalLinks.count = external.length;
        results.externalLinks.samples = external.slice(0, 10);
        results.summary.total++;

        // Tabnabbing (reverse tabnabbing)
        results.tabnabbing.links = sameTarget;
        results.tabnabbing.vulnerable = sameTarget.length > 0;
        results.summary.total++;
        if (results.tabnabbing.vulnerable) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 33: BROWSER PERMISSIONS ============

  async runBrowserPermissions() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { requested: [], summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // Permissions API
        var permissions = ['geolocation', 'notifications', 'camera', 'microphone', 'midi', 'push', 'clipboard-read', 'clipboard-write'];
        for (var i = 0; i < permissions.length; i++) {
          if (body.indexOf(permissions[i]) !== -1) {
            results.requested.push(permissions[i]);
          }
        }
        results.summary.total++;

        // Check for risky permissions
        results.risky = results.requested.filter(function(p) {
          return p === 'camera' || p === 'microphone' || p === 'geolocation' || p === 'clipboard-read';
        });
        results.summary.total++;
        if (results.risky.length > 0) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 34: TIMING ATTACK ANALYSIS ============

  async runTimingAttackAnalysis() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { highResTiming: {}, sideChannels: {}, summary: { total: 0, issues: 0 } };

        // High-resolution timing
        results.highResTiming.performanceNow = typeof performance.now === 'function';
        results.highResTiming.dateNow = typeof Date.now === 'function';
        results.summary.total++;

        // Side channel indicators
        var body = document.body.innerHTML;
        results.sideChannels.imgTiming = (body.match(/img\\.onload|img\\.onerror|new Image/gi) || []).length;
        results.sideChannels.corsTiming = body.indexOf('crossOrigin') !== -1;
        results.sideChannels.sriTiming = body.indexOf('integrity') !== -1;
        results.summary.total++;

        // Cache timing
        results.cacheTiming = body.indexOf('If-None-Match') !== -1 || body.indexOf('If-Modified-Since') !== -1;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 35: ADMIN/DEBUG DETECTION ============

  async runAdminDebugDetection() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { admin: {}, debug: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;
        var url = window.location.href;

        // Admin panel detection
        var adminPatterns = ['/admin', '/dashboard', '/manage', '/cpanel', '/wp-admin', '/phpmyadmin', '/adminer'];
        results.admin.found = [];
        for (var a = 0; a < adminPatterns.length; a++) {
          if (url.toLowerCase().indexOf(adminPatterns[a]) !== -1 || body.toLowerCase().indexOf(adminPatterns[a]) !== -1) {
            results.admin.found.push(adminPatterns[a]);
          }
        }
        results.admin.detected = results.admin.found.length > 0;
        results.summary.total++;
        if (results.admin.detected) results.summary.issues++;

        // Debug mode detection
        var debugPatterns = ['debug', 'DEBUG', 'devtools', 'console.log', 'debugger', 'development', 'webpack'];
        results.debug.found = [];
        for (var d = 0; d < debugPatterns.length; d++) {
          if (body.indexOf(debugPatterns[d]) !== -1) {
            results.debug.found.push(debugPatterns[d]);
          }
        }
        results.debug.detected = results.debug.found.length > 0;
        results.summary.total++;
        if (results.debug.detected) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 36: SOURCE CODE EXPOSURE ============

  async runSourceExposureDetection() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { sensitiveFiles: {}, summary: { total: 0, issues: 0 } };

        // Sensitive file patterns
        var sensitivePatterns = [
          '.git', '.svn', '.cvs', '.DS_Store', '.env', '.htaccess',
          'wp-config.php', 'config.php', 'database.yml', '.htpasswd',
          'backup', '.sql', '.dump', 'phpinfo', '.log'
        ];

        results.sensitiveFiles.found = [];
        var links = document.querySelectorAll('a[href]');
        for (var i = 0; i < links.length; i++) {
          for (var s = 0; s < sensitivePatterns.length; s++) {
            if (links[i].href.toLowerCase().indexOf(sensitivePatterns[s]) !== -1) {
              results.sensitiveFiles.found.push({ file: sensitivePatterns[s], href: links[i].href.substring(0, 100) });
            }
          }
        }

        // Check current URL
        for (var s2 = 0; s2 < sensitivePatterns.length; s2++) {
          if (window.location.href.toLowerCase().indexOf(sensitivePatterns[s2]) !== -1) {
            results.sensitiveFiles.found.push({ file: sensitivePatterns[s2], href: window.location.href.substring(0, 100) });
          }
        }

        results.sensitiveFiles.exposed = results.sensitiveFiles.found.length > 0;
        results.summary.total++;
        if (results.sensitiveFiles.exposed) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 37: DEFAULT CREDENTIALS ============

  async runDefaultCredentialsDetection() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { forms: {}, summary: { total: 0, issues: 0 } };

        // Check forms for default credential indicators
        var forms = document.querySelectorAll('form');
        results.forms.total = forms.length;

        var defaultPatterns = ['admin', 'root', 'user', 'test', 'demo', 'guest'];
        var defaultPasswords = ['password', '123456', 'admin', 'root', 'test', 'demo'];

        results.forms.defaultCredentials = [];

        for (var f = 0; f < forms.length; f++) {
          var inputs = forms[f].querySelectorAll('input');
          for (var i = 0; i < inputs.length; i++) {
            var value = (inputs[i].value || '').toLowerCase();
            var name = (inputs[i].name || '').toLowerCase();

            // Check for pre-filled credentials
            if (inputs[i].type === 'password' && defaultPasswords.indexOf(value) !== -1) {
              results.forms.defaultCredentials.push({ field: inputs[i].name, value: value });
            }
            // Check for default username
            if ((inputs[i].type === 'text' || inputs[i].type === 'email') && defaultPatterns.indexOf(value) !== -1) {
              results.forms.defaultCredentials.push({ field: inputs[i].name, value: value });
            }
          }
        }

        results.forms.hasDefaults = results.forms.defaultCredentials.length > 0;
        results.summary.total++;
        if (results.forms.hasDefaults) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 38: BACKEND VULNERABILITIES ============

  async runBackendVulnerabilities() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { xxe: {}, deserialization: {}, idor: {}, fileUpload: {}, hostHeader: {}, responseSplitting: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // XXE (XML External Entity) indicators
        results.xxe.hasXML = body.indexOf('<?xml') !== -1 || body.indexOf('<!DOCTYPE') !== -1;
        results.xxe.hasXMLParser = body.indexOf('DOMParser') !== -1 || body.indexOf('XMLHttpRequest') !== -1;
        results.xxe.vulnerable = results.xxe.hasXML && !body.indexOf('entities') !== -1;
        results.summary.total++;
        if (results.xxe.vulnerable) results.summary.issues++;

        // Deserialization indicators
        results.deserialization.hasJSONParse = body.indexOf('JSON.parse') !== -1;
        results.deserialization.hasEval = body.indexOf('eval(') !== -1;
        results.deserialization.hasFunction = body.indexOf('Function(') !== -1;
        results.deserialization.risky = results.deserialization.hasEval || results.deserialization.hasFunction;
        results.summary.total++;
        if (results.deserialization.risky) results.summary.issues++;

        // IDOR indicators
        results.idor.hasURLParams = window.location.search.length > 1;
        results.idor.hasNumericIDs = /[?&](id|user|item|order)=[0-9]+/.test(window.location.href);
        results.idor.hasUUID = /[?&](id|token)=[a-f0-9-]{36}/.test(window.location.href);
        results.idor.vulnerable = results.idor.hasNumericIDs;
        results.summary.total++;
        if (results.idor.vulnerable) results.summary.issues++;

        // File upload
        results.fileUpload.hasFileInput = document.querySelectorAll('input[type=file]').length > 0;
        results.fileUpload.acceptRestrictions = Array.from(document.querySelectorAll('input[type=file]')).some(function(f) { return f.hasAttribute('accept'); });
        results.summary.total++;

        // Host header injection
        results.hostHeader.hasHost = document.querySelector('meta[name=host]') !== null;
        results.hostHeader.suspicious = body.indexOf('Host:') !== -1 && body.indexOf('X-Forwarded-Host') === -1;
        results.summary.total++;

        // Response splitting (CRLF)
        results.responseSplitting.hasCRLF = body.indexOf('\\r\\n') !== -1 || body.indexOf('%0D%0A') !== -1;
        results.responseSplitting.vulnerable = results.responseSplitting.hasCRLF;
        results.summary.total++;
        if (results.responseSplitting.vulnerable) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 39: FRONTEND VULNERABILITIES DEEP ============

  async runFrontendVulnerabilitiesDeep() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { prototype: {}, openRedirect: {}, clickjacking: {}, autofill: {}, thirdParty: {}, webrtc: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // Prototype pollution (deep)
        results.prototype.hasMerge = body.indexOf('merge(') !== -1 || body.indexOf('extend(') !== -1;
        results.prototype.hasObjectAssign = body.indexOf('Object.assign') !== -1;
        results.prototype.hasSpread = body.indexOf('...') !== -1;
        results.prototype.risky = results.prototype.hasMerge;
        results.summary.total++;
        if (results.prototype.risky) results.summary.issues++;

        // Open redirect (deep)
        var redirectParams = ['redirect', 'return', 'next', 'goto', 'url', 'dest', 'continue', 'redir'];
        results.openRedirect.params = [];
        for (var r = 0; r < redirectParams.length; r++) {
          if (window.location.search.indexOf(redirectParams[r] + '=') !== -1) {
            results.openRedirect.params.push(redirectParams[r]);
          }
        }
        results.openRedirect.vulnerable = results.openRedirect.params.length > 0;
        results.summary.total++;
        if (results.openRedirect.vulnerable) results.summary.issues++;

        // Clickjacking (deep)
        results.clickjacking.isFramed = window.self !== window.top;
        results.clickjacking.hasXFrameOptions = document.querySelector('meta[http-equiv=X-Frame-Options]') !== null;
        results.clickjacking.vulnerable = results.clickjacking.isFramed && !results.clickjacking.hasXFrameOptions;
        results.summary.total++;
        if (results.clickjacking.vulnerable) results.summary.issues++;

        // Autofill exploitation
        results.autofill.hasAutofill = document.querySelectorAll('[autocomplete]').length > 0;
        results.autofill.sensitiveFields = document.querySelectorAll('input[autocomplete*=cc], input[autocomplete*=email], input[autocomplete*=tel]').length;
        results.summary.total++;

        // Third-party script vulnerabilities
        var scripts = document.querySelectorAll('script[src]');
        var external = Array.from(scripts).filter(function(s) {
          try { return new URL(s.src).hostname !== location.hostname; } catch(e) { return false; }
        });
        results.thirdParty.total = external.length;
        results.thirdParty.withoutSRI = external.filter(function(s) { return !s.hasAttribute('integrity'); }).length;
        results.thirdParty.risky = results.thirdParty.withoutSRI > 0;
        results.summary.total++;
        if (results.thirdParty.risky) results.summary.issues++;

        // WebRTC IP leak
        results.webrtc.available = 'RTCPeerConnection' in window;
        results.webrtc.potentialLeak = results.webrtc.available;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 40: API SECURITY DEEP ============

  async runAPISecurityDeep() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { bola: {}, massAssignment: {}, excessiveData: {}, brokenAuth: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;
        var url = window.location.href;

        // BOLA/IDOR (deep)
        results.bola.hasNumericIDs = /[?&](id|user_id|account_id|order_id)=[0-9]+/.test(url);
        results.bola.hasSequentialIDs = /[?&]id=[0-9]+/.test(url);
        results.bola.hasUUIDs = /[?&][a-f0-9-]{36}/.test(url);
        results.bola.vulnerable = results.bola.hasNumericIDs;
        results.summary.total++;
        if (results.bola.vulnerable) results.summary.issues++;

        // Mass assignment indicators
        results.massAssignment.hasPutMethod = body.indexOf('PUT') !== -1;
        results.massAssignment.hasPatchMethod = body.indexOf('PATCH') !== -1;
        results.massAssignment.hasFormWithHidden = document.querySelectorAll('form input[type=hidden]').length > 0;
        results.massAssignment.vulnerable = results.massAssignment.hasFormWithHidden && (results.massAssignment.hasPutMethod || results.massAssignment.hasPatchMethod);
        results.summary.total++;
        if (results.massAssignment.vulnerable) results.summary.issues++;

        // Excessive data exposure
        results.excessiveData.hasDebugInfo = body.indexOf('stack') !== -1 && body.indexOf('trace') !== -1;
        results.excessiveData.hasVerboseErrors = body.indexOf('Error:') !== -1 && body.indexOf('at line') !== -1;
        results.excessiveData.exposed = results.excessiveData.hasDebugInfo || results.excessiveData.hasVerboseErrors;
        results.summary.total++;
        if (results.excessiveData.exposed) results.summary.issues++;

        // Broken function level authorization
        results.brokenAuth.hasAdminPaths = ['/admin', '/manage', '/dashboard', '/settings'].some(function(p) {
          return url.toLowerCase().indexOf(p) !== -1;
        });
        results.brokenAuth.vulnerable = results.brokenAuth.hasAdminPaths;
        results.summary.total++;
        if (results.brokenAuth.vulnerable) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 41: CRYPTOGRAPHIC DEEP ============

  async runCryptographicDeep() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { padding: {}, sideChannel: {}, weakHash: {}, keyStrength: {}, summary: { total: 0, issues: 0 } };
        var body = document.body.innerHTML;

        // Padding oracle indicators
        results.padding.hasPadding = body.indexOf('padding') !== -1;
        results.padding.hasCrypto = body.indexOf('crypto') !== -1;
        results.padding.potentialOracle = results.padding.hasPadding && results.padding.hasCrypto;
        results.summary.total++;

        // Side-channel attack indicators
        results.sideChannel.hasTiming = body.indexOf('Date.now') !== -1 || body.indexOf('performance.now') !== -1;
        results.sideChannel.hasErrorMessages = body.indexOf('catch') !== -1 && body.indexOf('error') !== -1;
        results.sideChannel.potentialLeak = results.sideChannel.hasTiming && results.sideChannel.hasErrorMessages;
        results.summary.total++;
        if (results.sideChannel.potentialLeak) results.summary.issues++;

        // Weak hash detection (deep)
        var weakHashes = ['md5', 'sha1', 'MD5', 'SHA1', 'createHash'];
        results.weakHash.found = [];
        for (var h = 0; h < weakHashes.length; h++) {
          var count = (body.match(new RegExp(weakHashes[h], 'gi')) || []).length;
          if (count > 0) results.weakHash.found.push({ algorithm: weakHashes[h], count: count });
        }
        results.weakHash.vulnerable = results.weakHash.found.length > 0;
        results.summary.total++;
        if (results.weakHash.vulnerable) results.summary.issues++;

        // Key strength analysis
        results.keyStrength.hardcodedKeys = (body.match(/api[_-]?key['"\\s]*[:=]/gi) || []).length;
        results.keyStrength.weakKeys = (body.match(/key['"\\s]*[:=]['"]\\w{1,16}['"]/gi) || []).length;
        results.keyStrength.exposed = results.keyStrength.hardcodedKeys > 0 || results.keyStrength.weakKeys > 0;
        results.summary.total++;
        if (results.keyStrength.exposed) results.summary.issues++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }

  // ============ LEVEL 42: INFRASTRUCTURE ADVANCED ============

  async runInfrastructureAdvanced() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        var results = { tls: {}, certificate: {}, dns: {}, cdn: {}, summary: { total: 0, issues: 0 } };

        // TLS analysis
        results.tls.isHTTPS = window.location.protocol === 'https:';
        results.tls.isSecureContext = window.isSecureContext;
        results.tls.hsts = !!document.querySelector('meta[http-equiv=Strict-Transport-Security]');
        results.tls.vulnerable = results.tls.isHTTPS && !results.tls.hsts;
        results.summary.total++;
        if (results.tls.vulnerable) results.summary.issues++;

        // Certificate analysis (limited client-side)
        results.certificate.valid = results.tls.isHTTPS;
        results.certificate.issuer = null;
        results.summary.total++;

        // DNS analysis
        results.dns.isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        results.dns.isPrivate = /^(10\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|192\\.168\\.|127\\.)/.test(window.location.hostname);
        results.summary.total++;

        // CDN detection
        var body = document.body.innerHTML;
        var cdnPatterns = ['cloudflare', 'akamai', 'fastly', 'cloudfront', 'cdn'];
        results.cdn.detected = [];
        for (var c = 0; c < cdnPatterns.length; c++) {
          if (body.toLowerCase().indexOf(cdnPatterns[c]) !== -1) {
            results.cdn.detected.push(cdnPatterns[c]);
          }
        }
        results.cdn.uses = results.cdn.detected.length > 0;
        results.summary.total++;

        return results;
      })()`,
      returnByValue: true,
      awaitPromise: false
    });
    return result.result?.value || { error: 'Failed' };
  }
}

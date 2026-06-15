import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class SecurityAuthAnalyzer {
  constructor() {
    this.jwtPatterns = [
      /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/,
      /eyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+/
    ];

    this.weakAlgorithms = ['HS256', 'none', 'HS384', 'HS512'];
    this.strongAlgorithms = ['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512'];
  }

  async analyzeSessionManagement() {
    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const session = {
          cookies: document.cookie.split(';').filter(c => c.trim()),
          localStorage: Object.keys(localStorage),
          sessionStorage: Object.keys(sessionStorage),
          sessionIndicators: []
        };

        // Check for session cookies
        for (const cookie of session.cookies) {
          const [name] = cookie.trim().split('=');
          const lowerName = name.toLowerCase();
          
          if (lowerName.includes('session') || lowerName.includes('sid') || 
              lowerName.includes('token') || lowerName.includes('auth')) {
            session.sessionIndicators.push({
              type: 'cookie',
              name: name.trim(),
              hasValue: cookie.split('=').slice(1).join('=').length > 0
            });
          }
        }

        // Check for session storage
        for (const key of session.sessionStorage) {
          const lowerKey = key.toLowerCase();
          if (lowerKey.includes('session') || lowerKey.includes('token') || 
              lowerKey.includes('auth') || lowerKey.includes('user')) {
            session.sessionIndicators.push({
              type: 'sessionStorage',
              name: key,
              hasValue: sessionStorage.getItem(key).length > 0
            });
          }
        }

        // Check for local storage tokens
        for (const key of session.localStorage) {
          const lowerKey = key.toLowerCase();
          if (lowerKey.includes('token') || lowerKey.includes('auth') || 
              lowerKey.includes('jwt') || lowerKey.includes('session')) {
            session.sessionIndicators.push({
              type: 'localStorage',
              name: key,
              hasValue: localStorage.getItem(key).length > 0,
              securityRisk: 'HIGH'
            });
          }
        }

        return session;
      })()`,
      returnByValue: true
    });

    const session = result.result?.value || {};
    return this.analyzeSessionSecurity(session);
  }

  analyzeSessionSecurity(session) {
    const analysis = {
      cookies: session.cookies || [],
      storage: {
        localStorage: session.localStorage || [],
        sessionStorage: session.sessionStorage || []
      },
      indicators: session.sessionIndicators || [],
      issues: [],
      recommendations: []
    };

    // Check for tokens in localStorage (security risk)
    const localStorageTokens = analysis.storage.localStorage.filter(k => 
      k.toLowerCase().includes('token') || k.toLowerCase().includes('auth')
    );

    if (localStorageTokens.length > 0) {
      analysis.issues.push({
        type: 'Tokens in localStorage',
        severity: 'HIGH',
        details: localStorageTokens,
        recommendation: 'Move tokens to httpOnly cookies'
      });
    }

    // Check for session cookies without security flags
    for (const indicator of analysis.indicators) {
      if (indicator.type === 'cookie') {
        analysis.recommendations.push({
          type: 'Session Cookie',
          name: indicator.name,
          recommendations: [
            'Set Secure flag',
            'Set HttpOnly flag',
            'Set SameSite=Strict or Lax',
            'Set appropriate expiration'
          ]
        });
      }
    }

    return analysis;
  }

  async analyzeJWT() {
    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const jwtAnalysis = {
          tokens: [],
          inCookies: [],
          inHeaders: [],
          inStorage: []
        };

        // Check cookies for JWT
        const cookies = document.cookie.split(';');
        for (const cookie of cookies) {
          const [name, value] = cookie.trim().split('=');
          if (value && value.match(/^[A-Za-z0-9-_]+\\.[A-Za-z0-9-_]+\\.[A-Za-z0-9-_]+$/)) {
            jwtAnalysis.inCookies.push({
              name,
              header: value.split('.')[0],
              payload: value.split('.')[1]
            });
          }
        }

        // Check localStorage for JWT
        for (const key of Object.keys(localStorage)) {
          const value = localStorage.getItem(key);
          if (value && value.match(/^[A-Za-z0-9-_]+\\.[A-Za-z0-9-_]+\\.[A-Za-z0-9-_]+$/)) {
            jwtAnalysis.inStorage.push({
              key,
              header: value.split('.')[0],
              payload: value.split('.')[1]
            });
          }
        }

        // Check sessionStorage for JWT
        for (const key of Object.keys(sessionStorage)) {
          const value = sessionStorage.getItem(key);
          if (value && value.match(/^[A-Za-z0-9-_]+\\.[A-Za-z0-9-_]+\\.[A-Za-z0-9-_]+$/)) {
            jwtAnalysis.inStorage.push({
              key,
              header: value.split('.')[0],
              payload: value.split('.')[1]
            });
          }
        }

        return jwtAnalysis;
      })()`,
      returnByValue: true
    });

    const jwtData = result.result?.value || {};
    return this.analyzeJWTSecurity(jwtData);
  }

  analyzeJWTSecurity(jwtData) {
    const analysis = {
      tokens: jwtData.tokens || [],
      inCookies: jwtData.inCookies || [],
      inHeaders: jwtData.inHeaders || [],
      inStorage: jwtData.inStorage || [],
      issues: [],
      decoded: []
    };

    // Decode and analyze each token
    const allTokens = [
      ...analysis.inCookies.map(t => ({ ...t, source: 'cookie' })),
      ...analysis.inStorage.map(t => ({ ...t, source: 'storage' }))
    ];

    for (const token of allTokens) {
      try {
        const decoded = this.decodeJWT(token.header + '.' + token.payload + '.dummy');
        if (decoded) {
          analysis.decoded.push({
            source: token.source,
            name: token.name || token.key,
            header: decoded.header,
            payload: decoded.payload
          });

          // Check for weak algorithms
          if (this.weakAlgorithms.includes(decoded.header?.alg)) {
            analysis.issues.push({
              type: 'Weak JWT Algorithm',
              severity: 'HIGH',
              algorithm: decoded.header.alg,
              token: token.name || token.key,
              recommendation: 'Use RS256 or ES256 instead'
            });
          }

          // Check for 'none' algorithm
          if (decoded.header?.alg === 'none') {
            analysis.issues.push({
              type: 'JWT none Algorithm',
              severity: 'CRITICAL',
              token: token.name || token.key,
              recommendation: 'Remove none algorithm support'
            });
          }

          // Check expiration
          if (decoded.payload?.exp) {
            const expDate = new Date(decoded.payload.exp * 1000);
            const now = new Date();
            if (expDate < now) {
              analysis.issues.push({
                type: 'Expired JWT Token',
                severity: 'MEDIUM',
                token: token.name || token.key,
                expiredAt: expDate.toISOString()
              });
            }
          }

          // Check for sensitive data in payload
          const sensitiveFields = ['password', 'secret', 'credit_card', 'ssn'];
          for (const field of sensitiveFields) {
            if (decoded.payload && typeof decoded.payload === 'object') {
              const payloadStr = JSON.stringify(decoded.payload).toLowerCase();
              if (payloadStr.includes(field)) {
                analysis.issues.push({
                  type: 'Sensitive Data in JWT',
                  severity: 'HIGH',
                  token: token.name || token.key,
                  field
                });
              }
            }
          }
        }
      } catch (e) {
        // Skip invalid tokens
      }
    }

    return analysis;
  }

  decodeJWT(token) {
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

  async analyzePasswordForms() {
    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const forms = document.querySelectorAll('form');
        const passwordForms = [];

        for (const form of forms) {
          const passwordInputs = form.querySelectorAll('input[type="password"]');
          if (passwordInputs.length > 0) {
            const formData = {
              action: form.action || window.location.href,
              method: form.method || 'GET',
              hasAutocomplete: false,
              hasStrengthIndicator: false,
              hasMFA: false,
              issues: []
            };

            // Check autocomplete
            for (const input of passwordInputs) {
              if (input.getAttribute('autocomplete') === 'off') {
                formData.hasAutocomplete = true;
              }
            }

            // Check for strength indicator
            const formText = form.innerHTML.toLowerCase();
            if (formText.includes('strength') || formText.includes('weak') || 
                formText.includes('strong') || formText.includes('password-meter')) {
              formData.hasStrengthIndicator = true;
            }

            // Check for MFA
            const mfaKeywords = ['mfa', '2fa', 'two-factor', 'totp', 'sms', 'code', 'verify'];
            for (const keyword of mfaKeywords) {
              if (formText.includes(keyword)) {
                formData.hasMFA = true;
                break;
              }
            }

            // Check issues
            if (form.method.toUpperCase() !== 'POST') {
              formData.issues.push('Form does not use POST method');
            }
            if (!formData.hasAutocomplete) {
              formData.issues.push('Password autocomplete not disabled');
            }
            if (!formData.hasMFA) {
              formData.issues.push('No MFA indicator found');
            }

            passwordForms.push(formData);
          }
        }

        return passwordForms;
      })()`,
      returnByValue: true
    });

    return result.result?.value || [];
  }

  async runFullAnalysis() {
    const [session, jwt, passwordForms] = await Promise.all([
      this.analyzeSessionManagement(),
      this.analyzeJWT(),
      this.analyzePasswordForms()
    ]);

    return {
      session,
      jwt,
      passwordForms,
      summary: this.generateSummary(session, jwt, passwordForms)
    };
  }

  generateSummary(session, jwt, passwordForms) {
    const allIssues = [
      ...(session.issues || []),
      ...(jwt.issues || [])
    ];

    return {
      totalIssues: allIssues.length,
      critical: allIssues.filter(i => i.severity === 'CRITICAL').length,
      high: allIssues.filter(i => i.severity === 'HIGH').length,
      medium: allIssues.filter(i => i.severity === 'MEDIUM').length,
      low: allIssues.filter(i => i.severity === 'LOW').length,
      sessionIndicators: session.indicators?.length || 0,
      jwtTokens: (jwt.inCookies?.length || 0) + (jwt.inStorage?.length || 0),
      passwordForms: passwordForms.length
    };
  }
}

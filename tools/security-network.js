import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class SecurityNetworkAnalyzer {
  constructor() {
    this.capturedRequests = [];
    this.capturedResponses = [];
    this.apiEndpoints = [];
    this.cookies = [];
    this.websockets = [];
  }

  async captureTraffic() {
    const tab = await getActiveTab();
    await attach(tab.id);

    // Enable Network domain
    await sendCommand("Network.enable");

    // Get performance entries for existing requests
    const perfResult = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const entries = performance.getEntriesByType('resource');
        return entries.map(e => ({
          name: e.name,
          type: e.initiatorType,
          duration: e.duration,
          size: e.transferSize,
          protocol: e.nextHopProtocol
        }));
      })()`,
      returnByValue: true
    });

    this.capturedRequests = perfResult.result?.value || [];

    return this.analyzeTraffic();
  }

  analyzeTraffic() {
    const analysis = {
      totalRequests: this.capturedRequests.length,
      byType: this.groupByType(),
      byProtocol: this.groupByProtocol(),
      externalRequests: this.findExternalRequests(),
      insecureRequests: this.findInsecureRequests(),
      apiEndpoints: this.discoverAPIEndpoints(),
      issues: []
    };

    // Check for issues
    if (analysis.insecureRequests.length > 0) {
      analysis.issues.push({
        type: 'Insecure Requests',
        severity: 'HIGH',
        count: analysis.insecureRequests.length,
        details: analysis.insecureRequests.slice(0, 5)
      });
    }

    if (analysis.externalRequests.length > 0) {
      analysis.issues.push({
        type: 'External Requests',
        severity: 'MEDIUM',
        count: analysis.externalRequests.length,
        details: analysis.externalRequests.slice(0, 5)
      });
    }

    return analysis;
  }

  groupByType() {
    const groups = {};
    for (const req of this.capturedRequests) {
      const type = req.type || 'other';
      groups[type] = (groups[type] || 0) + 1;
    }
    return groups;
  }

  groupByProtocol() {
    const groups = {};
    for (const req of this.capturedRequests) {
      const protocol = req.protocol || 'unknown';
      groups[protocol] = (groups[protocol] || 0) + 1;
    }
    return groups;
  }

  findExternalRequests() {
    const currentHost = window.location.hostname;
    return this.capturedRequests.filter(req => {
      try {
        const url = new URL(req.name);
        return url.hostname !== currentHost;
      } catch {
        return false;
      }
    });
  }

  findInsecureRequests() {
    return this.capturedRequests.filter(req => {
      return req.name.startsWith('http://');
    });
  }

  discoverAPIEndpoints() {
    const endpoints = [];
    const currentHost = window.location.hostname;

    for (const req of this.capturedRequests) {
      try {
        const url = new URL(req.name);

        // Check for API patterns
        if (url.pathname.match(/\/api\/|\/v\d+\/|\/graphql|\/rest\//i)) {
          endpoints.push({
            url: req.name,
            method: req.method || 'GET',
            type: 'API',
            host: url.hostname
          });
        }

        // Check for JSON responses
        if (req.name.endsWith('.json') || req.name.includes('?format=json')) {
          endpoints.push({
            url: req.name,
            method: req.method || 'GET',
            type: 'JSON',
            host: url.hostname
          });
        }

        // Check for GraphQL
        if (url.pathname.includes('graphql')) {
          endpoints.push({
            url: req.name,
            method: req.method || 'POST',
            type: 'GraphQL',
            host: url.hostname
          });
        }
      } catch {
        // Skip invalid URLs
      }
    }

    this.apiEndpoints = endpoints;
    return endpoints;
  }

  async analyzeCookies() {
    const tab = await getActiveTab();
    await attach(tab.id);

    // Get all cookies
    const cookies = await sendCommand("Network.getAllCookies");

    this.cookies = cookies.cookies || [];

    return this.analyzeCookieSecurity();
  }

  analyzeCookieSecurity() {
    const analysis = {
      total: this.cookies.length,
      secure: [],
      insecure: [],
      httpOnly: [],
      notHttpOnly: [],
      sameSite: [],
      issues: []
    };

    for (const cookie of this.cookies) {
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

      if (cookie.sameSite) {
        analysis.sameSite.push(cookie.name);
      }
    }

    // Generate issues
    if (analysis.insecure.length > 0) {
      analysis.issues.push({
        type: 'Cookies without Secure flag',
        severity: 'HIGH',
        count: analysis.insecure.length,
        cookies: analysis.insecure
      });
    }

    if (analysis.notHttpOnly.length > 0) {
      analysis.issues.push({
        type: 'Cookies without HttpOnly flag',
        severity: 'MEDIUM',
        count: analysis.notHttpOnly.length,
        cookies: analysis.notHttpOnly
      });
    }

    // Check for session cookies
    const sessionCookies = this.cookies.filter(c =>
      c.name.toLowerCase().includes('session') ||
      c.name.toLowerCase().includes('sid') ||
      c.name.toLowerCase().includes('token')
    );

    for (const cookie of sessionCookies) {
      if (!cookie.secure || !cookie.httpOnly) {
        analysis.issues.push({
          type: 'Insecure session cookie',
          severity: 'CRITICAL',
          cookie: cookie.name,
          issues: [
            !cookie.secure && 'Missing Secure flag',
            !cookie.httpOnly && 'Missing HttpOnly flag'
          ].filter(Boolean)
        });
      }
    }

    return analysis;
  }

  async analyzeWebSockets() {
    const tab = await getActiveTab();
    await attach(tab.id);

    // Check for WebSocket connections
    const wsResult = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const wsConnections = [];
        
        // Check for WebSocket instances
        if (window.WebSocket) {
          // Look for WebSocket URLs in scripts
          const scripts = document.querySelectorAll('script');
          for (const script of scripts) {
            const content = script.textContent;
            const wsMatches = content.match(/wss?:\/\/[^'"]+/g);
            if (wsMatches) {
              wsConnections.push(...wsMatches);
            }
          }
        }
        
        return wsConnections;
      })()`,
      returnByValue: true
    });

    this.websockets = wsResult.result?.value || [];

    return this.analyzeWebSocketSecurity();
  }

  analyzeWebSocketSecurity() {
    const analysis = {
      total: this.websockets.length,
      secure: [],
      insecure: [],
      issues: []
    };

    for (const ws of this.websockets) {
      if (ws.startsWith('wss://')) {
        analysis.secure.push(ws);
      } else {
        analysis.insecure.push(ws);
      }
    }

    if (analysis.insecure.length > 0) {
      analysis.issues.push({
        type: 'Insecure WebSocket connections',
        severity: 'HIGH',
        count: analysis.insecure.length,
        connections: analysis.insecure
      });
    }

    return analysis;
  }

  async runFullAnalysis() {
    const [traffic, cookies, websockets] = await Promise.all([
      this.captureTraffic(),
      this.analyzeCookies(),
      this.analyzeWebSockets()
    ]);

    return {
      traffic,
      cookies,
      websockets,
      summary: this.generateSummary(traffic, cookies, websockets)
    };
  }

  generateSummary(traffic, cookies, websockets) {
    const allIssues = [
      ...(traffic.issues || []),
      ...(cookies.issues || []),
      ...(websockets.issues || [])
    ];

    return {
      totalIssues: allIssues.length,
      critical: allIssues.filter(i => i.severity === 'CRITICAL').length,
      high: allIssues.filter(i => i.severity === 'HIGH').length,
      medium: allIssues.filter(i => i.severity === 'MEDIUM').length,
      low: allIssues.filter(i => i.severity === 'LOW').length,
      requests: traffic.totalRequests || 0,
      cookies: cookies.total || 0,
      websockets: websockets.total || 0
    };
  }
}

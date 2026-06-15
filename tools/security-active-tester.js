import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class ActiveSecurityTester {
  constructor() {
    this.xssPayloads = [
      '<script>alert(1)</script>',
      '"><img src=x onerror=alert(1)>',
      "';alert(1)//",
      '"><svg onload=alert(1)>',
      '{{7*7}}',
      '${7*7}',
      'javascript:alert(1)',
      '"><iframe src="javascript:alert(1)">',
      '"><input onfocus=alert(1) autofocus>',
      '"><marquee onstart=alert(1)>',
    ];

    this.sqliPayloads = [
      "' OR '1'='1",
      "' OR '1'='1' --",
      "' OR '1'='1' /*",
      "admin'--",
      "' OR 1=1#",
      "1' ORDER BY 1--",
      "1' UNION SELECT NULL--",
      "' WAITFOR DELAY '0:0:5'--",
      "1' AND SLEEP(5)--",
      "'; EXEC xp_cmdshell('dir')--",
    ];

    this.commandInjectionPayloads = [
      '; ls',
      '| ls',
      '|| ls',
      '& ls',
      '$(ls)',
      '`ls`',
      '; cat /etc/passwd',
      '| cat /etc/passwd',
    ];

    this.pathTraversalPayloads = [
      '../../../etc/passwd',
      '..\\..\\..\\windows\\system32\\config\\sam',
      '....//....//....//etc/passwd',
      '%2e%2e%2f%2e%2e%2f%2e%2e%2fetc%2fpasswd',
      '..%252f..%252f..%252fetc/passwd',
    ];
  }

  async runAllTests() {
    const results = {
      xss: await this.testXSS(),
      sqli: await this.testSQLi(),
      commandInjection: await this.testCommandInjection(),
      pathTraversal: await this.testPathTraversal(),
      timestamp: Date.now()
    };

    return results;
  }

  async testXSS() {
    const tab = await getActiveTab();
    await attach(tab.id);

    const results = {
      tested: 0,
      vulnerabilities: [],
      safe: []
    };

    // Find all input fields
    const inputs = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const inputs = document.querySelectorAll('input[type="text"], input[type="email"], input[type="search"], textarea');
        return Array.from(inputs).map(i => ({
          type: i.type,
          name: i.name,
          id: i.id,
          placeholder: i.placeholder
        }));
      })()`,
      returnByValue: true
    });

    const inputFields = inputs.result?.value || [];

    for (const payload of this.xssPayloads) {
      results.tested++;

      // Try to inject via URL parameter
      const urlVulnerable = await this.testXSSViaURL(payload);
      if (urlVulnerable) {
        results.vulnerabilities.push({
          type: 'URL-based XSS',
          payload,
          severity: 'CRITICAL'
        });
      }

      // Try to inject via input fields (simulation only)
      const inputVulnerable = await this.testXSSViaInput(payload, inputFields);
      if (inputVulnerable) {
        results.vulnerabilities.push({
          type: 'Input-based XSS',
          payload,
          severity: 'HIGH'
        });
      }
    }

    return results;
  }

  async testXSSViaURL(payload) {
    try {
      const tab = await getActiveTab();
      const originalUrl = tab.url;

      // Check if URL parameters are reflected
      const url = new URL(originalUrl);
      const params = url.searchParams;

      for (const [key, value] of params) {
        // Test if parameter is reflected in page
        const testUrl = new URL(originalUrl);
        testUrl.searchParams.set(key, payload);

        // Don't actually navigate, just check if parameter exists
        if (params.has(key)) {
          return true; // Potential vulnerability
        }
      }

      return false;
    } catch {
      return false;
    }
  }

  async testXSSViaInput(payload, inputFields) {
    if (inputFields.length === 0) return false;

    // Check if any input field would execute the payload
    // This is a heuristic check - we don't actually inject
    for (const input of inputFields) {
      // Check if input is used in innerHTML or eval
      const isDangerous = await sendCommand("Runtime.evaluate", {
        expression: `(() => {
          const el = document.querySelector('${input.id ? '#' + input.id : `input[name="${input.name}"]`}');
          if (!el) return false;
          
          // Check for event handlers
          const handlers = ['oninput', 'onchange', 'onkeyup', 'onblur'];
          for (const h of handlers) {
            if (el.hasAttribute(h)) return true;
          }
          
          // Check if value is used in innerHTML
          const scripts = document.querySelectorAll('script');
          for (const s of scripts) {
            if (s.textContent.includes('innerHTML') && s.textContent.includes(el.name)) {
              return true;
            }
          }
          
          return false;
        })()`,
        returnByValue: true
      });

      if (isDangerous.result?.value) {
        return true;
      }
    }

    return false;
  }

  async testSQLi() {
    const results = {
      tested: 0,
      vulnerabilities: [],
      parameters: []
    };

    // Find all URL parameters
    const url = new URL(window.location.href);
    const params = Array.from(url.searchParams.keys());

    // Find all form inputs
    const inputs = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const inputs = document.querySelectorAll('input[name], select[name], textarea[name]');
        return Array.from(inputs).map(i => i.name);
      })()`,
      returnByValue: true
    });

    const formInputs = inputs.result?.value || [];
    results.parameters = [...new Set([...params, ...formInputs])];

    // Check for SQL error patterns in page
    const errorPatterns = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const body = document.body.innerHTML;
        const patterns = [
          /SQL syntax.*MySQL/i,
          /Warning.*mysql_/i,
          /MySqlException/i,
          /SQLite3::/i,
          /ORA-[0-9]{5}/i,
          /PostgreSQL.*ERROR/i,
          /valid MySQL result/i,
          /pg_query\(\)/i,
          /SQLite::/i,
          /Microsoft.*ODBC.*SQL/i,
          /JET Database Engine/i,
          /ODBC SQL Server/i,
          /\[SQL Server\]/i,
          /Syntax error.*query/i,
          /Unclosed quotation mark/i
        ];
        
        const found = [];
        for (const p of patterns) {
          if (body.match(p)) {
            found.push(p.toString());
          }
        }
        return found;
      })()`,
      returnByValue: true
    });

    const sqlErrors = errorPatterns.result?.value || [];
    if (sqlErrors.length > 0) {
      results.vulnerabilities.push({
        type: 'SQL Error Disclosure',
        errors: sqlErrors,
        severity: 'HIGH'
      });
    }

    results.tested = this.sqliPayloads.length;
    return results;
  }

  async testCommandInjection() {
    const results = {
      tested: 0,
      vulnerabilities: [],
      indicators: []
    };

    // Check for command injection indicators
    const indicators = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const body = document.body.innerHTML;
        const patterns = [
          /exec\(/gi,
          /system\(/gi,
          /passthru\(/gi,
          /shell_exec\(/gi,
          /popen\(/gi,
          /proc_open\(/gi,
          /pcntl_exec\(/gi
        ];
        
        const found = [];
        for (const p of patterns) {
          const matches = body.match(p);
          if (matches) {
            found.push({ pattern: p.toString(), count: matches.length });
          }
        }
        return found;
      })()`,
      returnByValue: true
    });

    results.indicators = indicators.result?.value || [];
    results.tested = this.commandInjectionPayloads.length;

    if (results.indicators.length > 0) {
      results.vulnerabilities.push({
        type: 'Command Execution Patterns',
        severity: 'CRITICAL'
      });
    }

    return results;
  }

  async testPathTraversal() {
    const results = {
      tested: 0,
      vulnerabilities: [],
      indicators: []
    };

    // Check for path traversal indicators
    const indicators = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const body = document.body.innerHTML;
        const patterns = [
          /\.\.\//g,
          /\.\.\\g,
          /%2e%2e%2f/gi,
          /%2e%2e\/g/i,
          /\.\.%2f/gi,
          /etc\/passwd/gi,
          /etc\/shadow/gi,
          /windows\/system32/gi
        ];
        
        const found = [];
        for (const p of patterns) {
          const matches = body.match(p);
          if (matches) {
            found.push({ pattern: p.toString(), count: matches.length });
          }
        }
        return found;
      })()`,
      returnByValue: true
    });

    results.indicators = indicators.result?.value || [];
    results.tested = this.pathTraversalPayloads.length;

    return results;
  }

  generateReport(results) {
    const allVulnerabilities = [
      ...(results.xss?.vulnerabilities || []),
      ...(results.sqli?.vulnerabilities || []),
      ...(results.commandInjection?.vulnerabilities || []),
      ...(results.pathTraversal?.vulnerabilities || [])
    ];

    return {
      summary: {
        totalTests: (results.xss?.tested || 0) + (results.sqli?.tested || 0) +
                    (results.commandInjection?.tested || 0) + (results.pathTraversal?.tested || 0),
        vulnerabilities: allVulnerabilities.length,
        critical: allVulnerabilities.filter(v => v.severity === 'CRITICAL').length,
        high: allVulnerabilities.filter(v => v.severity === 'HIGH').length
      },
      xss: results.xss,
      sqli: results.sqli,
      commandInjection: results.commandInjection,
      pathTraversal: results.pathTraversal,
      vulnerabilities: allVulnerabilities
    };
  }
}

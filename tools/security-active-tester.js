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
  }

  async runAllTests() {
    const results = {
      xss: await this.testXSS(),
      sqli: await this.testSQLi(),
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
      safe: [],
      details: []
    };

    const inputs = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const inputs = document.querySelectorAll('input[type="text"], input[type="email"], input[type="search"], textarea');
        return Array.from(inputs).map(i => ({
          type: i.type,
          name: i.name,
          id: i.id,
          placeholder: i.placeholder,
          selector: i.id ? '#' + CSS.escape(i.id) : 'input[name="' + CSS.escape(i.name) + '"]'
        }));
      })()`,
      returnByValue: true
    });

    const inputFields = inputs.result?.value || [];

    const urlTest = await this.testXSSViaURLReflection();
    if (urlTest.reflected) {
      results.vulnerabilities.push({
        type: 'Reflected XSS via URL parameter',
        parameter: urlTest.parameter,
        severity: 'CRITICAL',
        detail: 'URL parameter value is reflected in page DOM without sanitization'
      });
    }
    results.details.push({ test: 'URL reflection', result: urlTest });

    for (const input of inputFields) {
      if (!input.name && !input.id) continue;
      results.tested++;

      const inputTest = await this.testInputFieldXSS(input);
      results.details.push({ test: `input:${input.name || input.id}`, result: inputTest });

      if (inputTest.dangerous) {
        results.vulnerabilities.push({
          type: 'DOM XSS via input field',
          field: input.name || input.id,
          severity: 'HIGH',
          detail: inputTest.reason
        });
      } else {
        results.safe.push({ field: input.name || input.id });
      }
    }

    const domSinkTest = await this.testDOMXSSSinks();
    results.details.push({ test: 'DOM sinks', result: domSinkTest });
    if (domSinkTest.hasUnsafeSinks) {
      results.vulnerabilities.push({
        type: 'DOM XSS sinks detected',
        severity: 'MEDIUM',
        detail: domSinkTest.sinks.join(', ')
      });
    }

    return results;
  }

  async testXSSViaURLReflection() {
    try {
      const tab = await getActiveTab();
      const url = new URL(tab.url);
      const params = Array.from(url.searchParams.entries());

      if (params.length === 0) {
        return { reflected: false, reason: 'No URL parameters' };
      }

      for (const [key, value] of params) {
        if (!value || value.length < 3) continue;

        const marker = `__sec_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}__`;
        const testUrl = new URL(tab.url);
        testUrl.searchParams.set(key, marker);

        const reflectionCheck = await sendCommand("Runtime.evaluate", {
          expression: `(() => {
            const html = document.documentElement.outerHTML;
            const text = document.body.textContent;
            return {
              inHTML: html.includes('${marker}'),
              inText: text.includes('${marker}'),
              inAttribute: html.includes('${marker}')
            };
          })()`,
          returnByValue: true
        });

        const check = reflectionCheck.result?.value;
        if (check?.inHTML) {
          const isUnescaped = await sendCommand("Runtime.evaluate", {
            expression: `(() => {
              const html = document.documentElement.outerHTML;
              const idx = html.indexOf('${marker}');
              if (idx === -1) return false;
              const context = html.substring(Math.max(0, idx - 50), idx + '${marker}'.length + 50);
              const hasQuoteBefore = context.charAt(context.indexOf('${marker}') - 1) === '"';
              const hasAngleBracket = html.includes('<' + '${marker}') || html.includes('>' + '${marker}');
              return hasQuoteBefore || hasAngleBracket;
            })()`,
            returnByValue: true
          });

          const isUnescapedVal = isUnescaped.result?.value;
          if (isUnescapedVal) {
            return {
              reflected: true,
              parameter: key,
              reason: `Parameter "${key}" is reflected in HTML without proper escaping`
            };
          }
        }

        if (check?.inText && !check?.inHTML) {
          return {
            reflected: false,
            parameter: key,
            reason: `Parameter "${key}" is reflected as text content only (safe)`
          };
        }
      }

      return { reflected: false, reason: 'No unescaped reflections found' };
    } catch {
      return { reflected: false, reason: 'Test failed' };
    }
  }

  async testInputFieldXSS(input) {
    const selector = input.selector;
    if (!selector) return { dangerous: false, reason: 'No selector' };

    const safeSelector = selector.replace(/'/g, "\\'");

    const check = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const el = document.querySelector('${safeSelector}');
        if (!el) return { dangerous: false, reason: 'Element not found' };

        const dangerousHandlers = ['oninput', 'onchange', 'onkeyup', 'onkeydown',
          'onblur', 'onfocus', 'onmouseover', 'onclick', 'ondblclick',
          'onsubmit', 'onreset', 'onload', 'onerror'];
        const foundHandlers = [];
        for (const h of dangerousHandlers) {
          if (el.hasAttribute(h)) foundHandlers.push(h);
        }
        if (foundHandlers.length > 0) {
          return { dangerous: true, reason: 'Inline event handlers: ' + foundHandlers.join(', ') };
        }

        const form = el.closest('form');
        if (form) {
          const formAction = form.action;
          const isExternal = formAction && !formAction.startsWith(window.location.origin);
          if (isExternal) {
            return { dangerous: true, reason: 'Form submits to external URL: ' + formAction };
          }
        }

        const scripts = document.querySelectorAll('script:not([src])');
        for (const s of scripts) {
          const text = s.textContent;
          if (text.includes('innerHTML') || text.includes('outerHTML') || text.includes('insertAdjacentHTML')) {
            if (el.name && text.includes(el.name)) {
              return { dangerous: true, reason: 'Input name referenced near innerHTML/outerHTML in inline script' };
            }
          }
          if (text.includes('eval(') || text.includes('Function(')) {
            if (el.name && text.includes(el.name)) {
              return { dangerous: true, reason: 'Input name referenced near eval/Function in inline script' };
            }
          }
        }

        return { dangerous: false, reason: 'No dangerous patterns found' };
      })()`,
      returnByValue: true
    });

    return check.result?.value || { dangerous: false, reason: 'Check failed' };
  }

  async testDOMXSSSinks() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const scripts = document.querySelectorAll('script:not([src])');
        const sinks = [];
        const sinkPatterns = [
          { pattern: /\\.innerHTML\\s*=/g, name: 'innerHTML assignment' },
          { pattern: /\\.outerHTML\\s*=/g, name: 'outerHTML assignment' },
          { pattern: /document\\.write(ln)?\\s*\\(/g, name: 'document.write()' },
          { pattern: /eval\\s*\\(/g, name: 'eval()' },
          { pattern: /new\\s+Function\\s*\\(/g, name: 'Function constructor' },
          { pattern: /insertAdjacentHTML\\s*\\(/g, name: 'insertAdjacentHTML()' },
          { pattern: /setTimeout\\s*\\(['"]/g, name: 'setTimeout with string' },
          { pattern: /setInterval\\s*\\(['"]/g, name: 'setInterval with string' }
        ];

        for (const s of scripts) {
          const text = s.textContent;
          for (const { pattern, name } of sinkPatterns) {
            const regex = new RegExp(pattern.source, pattern.flags);
            if (regex.test(text)) {
              sinks.push(name);
            }
          }
        }

        const uniqueSinks = [...new Set(sinks)];
        return {
          hasUnsafeSinks: uniqueSinks.length > 0,
          sinks: uniqueSinks,
          scriptCount: scripts.length
        };
      })()`,
      returnByValue: true
    });

    return result.result?.value || { hasUnsafeSinks: false, sinks: [], scriptCount: 0 };
  }

  async testSQLi() {
    const results = {
      tested: 0,
      vulnerabilities: [],
      parameters: [],
      details: []
    };

    const urlParams = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const params = [];
        const urlParams = new URLSearchParams(window.location.search);
        for (const [key, value] of urlParams) {
          params.push({ name: key, value: value, source: 'url' });
        }
        const inputs = document.querySelectorAll('input[name], select[name], textarea[name]');
        for (const input of inputs) {
          params.push({ name: input.name, value: input.value || '', source: 'form' });
        }
        return params;
      })()`,
      returnByValue: true
    });

    const params = urlParams.result?.value || [];
    results.parameters = params.map(p => p.name);

    const errorCheck = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const body = document.body.textContent || '';
        const errorPatterns = [
          /SQL syntax.*MySQL/i,
          /Warning.*mysql_/i,
          /MySqlException/i,
          /SQLite3::/i,
          /ORA-[0-9]{5}/i,
          /PostgreSQL.*ERROR/i,
          /valid MySQL result/i,
          /pg_query\\(\\)/i,
          /Microsoft.*ODBC.*SQL/i,
          /JET Database Engine/i,
          /ODBC SQL Server/i,
          /\\[SQL Server\\]/i,
          /Syntax error.*query/i,
          /Unclosed quotation mark/i,
          /unterminated.*string/i,
          /You have an error in your SQL/i
        ];

        const found = [];
        for (const p of errorPatterns) {
          const match = body.match(p);
          if (match) {
            found.push(match[0].substring(0, 100));
          }
        }
        return found;
      })()`,
      returnByValue: true
    });

    const sqlErrors = errorCheck.result?.value || [];
    if (sqlErrors.length > 0) {
      results.vulnerabilities.push({
        type: 'SQL Error Disclosure',
        errors: sqlErrors,
        severity: 'HIGH',
        detail: 'SQL error messages found in page content - indicates potential SQL injection vulnerability'
      });
      results.details.push({ test: 'SQL error disclosure', found: sqlErrors });
    }

    const formInputs = params.filter(p => p.source === 'form');
    const urlOnlyParams = params.filter(p => p.source === 'url');

    if (formInputs.length > 0) {
      results.details.push({
        test: 'Form parameters',
        count: formInputs.length,
        names: formInputs.map(p => p.name),
        note: 'Forms with input fields detected - manual testing recommended for SQL injection'
      });
    }

    if (urlOnlyParams.length > 0) {
      results.details.push({
        test: 'URL parameters',
        count: urlOnlyParams.length,
        names: urlOnlyParams.map(p => p.name),
        note: 'URL parameters detected - manual testing recommended for SQL injection'
      });
    }

    results.tested = this.sqliPayloads.length;
    return results;
  }

  generateReport(results) {
    const allVulnerabilities = [
      ...(results.xss?.vulnerabilities || []),
      ...(results.sqli?.vulnerabilities || [])
    ];

    return {
      summary: {
        totalTests: (results.xss?.tested || 0) + (results.sqli?.tested || 0),
        vulnerabilities: allVulnerabilities.length,
        critical: allVulnerabilities.filter(v => v.severity === 'CRITICAL').length,
        high: allVulnerabilities.filter(v => v.severity === 'HIGH').length,
        medium: allVulnerabilities.filter(v => v.severity === 'MEDIUM').length
      },
      xss: results.xss,
      sqli: results.sqli,
      vulnerabilities: allVulnerabilities
    };
  }
}

# Security Audit Report: mangalicht.ru

**Date:** 2026-06-17
**Target:** https://mangalicht.ru/
**Auditor:** OpenWeb Security Scanner (SECDEEP)

---

## Executive Summary

| Category | Findings | Risk |
|----------|----------|------|
| SSL/TLS | HTTPS enabled, no HSTS | MEDIUM |
| CSP | Present with weaknesses | MEDIUM |
| XSS | No eval/innerHTML/document.write | LOW |
| SQL Injection | No patterns detected | LOW |
| Command Injection | No patterns detected | LOW |
| Path Traversal | Not vulnerable | LOW |
| Open Redirect | Not vulnerable | LOW |
| SSRF | No patterns detected | LOW |
| Cookies | 0 cookies | LOW |
| External Resources | 4 third-party | MEDIUM |

---

## SECDEEP-01: XSS Injection Testing

| Test | Result | Details |
|------|--------|---------|
| eval() usage | ✅ PASS | 0 occurrences |
| innerHTML assignment | ✅ PASS | 0 occurrences |
| document.write | ✅ PASS | 0 occurrences |
| javascript: links | ✅ PASS | 0 links |
| data: URIs | ✅ PASS | 0 URIs |
| outerHTML assignment | ✅ PASS | 0 occurrences |

**Verdict:** No XSS vulnerabilities detected in client-side code.

---

## SECDEEP-02: SQL Injection Testing

| Test | Result | Details |
|------|--------|---------|
| SELECT * | ⚠️ INFO | 1 occurrence (in JS string, not query) |
| UNION SELECT | ✅ PASS | 0 occurrences |
| OR 1=1 | ✅ PASS | 0 occurrences |
| URL parameters | ✅ PASS | 0 parameters |

**Verdict:** No SQL injection patterns detected. URL has no query parameters.

---

## SECDEEP-03: Command Injection Testing

| Test | Result | Details |
|------|--------|---------|
| Semicolons | ✅ PASS | 0 occurrences |
| Pipe operators | ⚠️ INFO | 53997 (CSS/HTML false positives) |
| Backticks | ✅ PASS | 0 occurrences |

**Verdict:** No command injection patterns detected.

---

## SECDEEP-04: Path Traversal Testing

| Test | Result | Details |
|------|--------|---------|
| ../ traversal | ✅ PASS | Not found |
| Encoded traversal | ✅ PASS | Not found |
| /etc/passwd | ✅ PASS | Not found |
| Windows paths | ✅ PASS | Not found |

**Verdict:** No path traversal vulnerabilities detected.

---

## SECDEEP-05: Open Redirect Testing

| Test | Result | Details |
|------|--------|---------|
| Redirect parameters | ✅ PASS | None found |
| Meta refresh | ✅ PASS | Not present |
| Location assign | ✅ PASS | Not found |

**Verdict:** No open redirect vulnerabilities detected.

---

## SECDEEP-06: SSRF Testing

| Test | Result | Details |
|------|--------|---------|
| fetch() calls | ✅ PASS | 0 occurrences |
| XMLHttpRequest | ✅ PASS | 0 occurrences |
| URL parameters | ✅ PASS | None found |
| JSONP | ✅ PASS | Not found |

**Verdict:** No SSRF patterns detected.

---

## SECDEEP-07: HTTP Traffic Analysis

| Metric | Value |
|--------|-------|
| Total requests | 49 |
| Third-party requests | 13 |
| By type: fetch | 23 |
| By type: script | 16 |
| By type: link | 5 |
| By type: img | 3 |
| By type: css | 1 |

**Finding:** 13 third-party requests increase attack surface.

---

## SECDEEP-08: API Discovery

| Metric | Value |
|--------|-------|
| API endpoints | 0 |
| Total scripts | 3 |
| External scripts | 2 |

**Finding:** No exposed API endpoints detected.

---

## SECDEEP-09: WebSocket Analysis

| Metric | Value |
|--------|-------|
| WebSocket mentions | 0 |
| WSS connections | 0 |
| WS (insecure) | 0 |

**Verdict:** No WebSocket usage detected.

---

## SECDEEP-10: Cookie Analysis

| Metric | Value |
|--------|-------|
| Total cookies | 0 |
| Session cookie | No |
| Auth cookie | No |

**Verdict:** Site uses no cookies (likely static content).

---

## SECDEEP-11: CORS Testing

| Test | Result |
|------|--------|
| fetch() calls | 0 |
| XHR calls | 0 |
| CORS issues | None |

**Verdict:** No CORS misconfigurations detected.

---

## SECDEEP-12: SSL/TLS Analysis

| Test | Result | Status |
|------|--------|--------|
| HTTPS | Yes | ✅ |
| Secure Context | Yes | ✅ |
| HSTS | Missing | 🔴 CRITICAL |
| Protocol | HTTPS | ✅ |

**Finding:** Missing HSTS header allows downgrade attacks.

---

## SECDEEP-13: Information Gathering

| Test | Result |
|------|--------|
| React | Not detected |
| Vue.js | Not detected |
| Angular | Not detected |
| jQuery | Not detected |
| Generator meta | None |
| HTML comments | 0 |

**Verdict:** No framework fingerprints or leaked comments.

---

## SECDEEP-14: CSP Analysis

| Directive | Present | Issues |
|-----------|---------|--------|
| default-src | ✅ | 'self' |
| style-src | ⚠️ | 'unsafe-inline' |
| font-src | ✅ | googleapis |
| script-src | 🔴 | 'unsafe-eval', 'unsafe-hashes' |
| img-src | ✅ | data:, blob:, yandex |
| connect-src | ✅ | yandex domains |
| frame-src | ✅ | yandex domains |

**Critical Issues:**
- `'unsafe-eval'` in script-src allows code execution
- `'unsafe-inline'` in style-src allows injection
- Missing: `object-src`, `base-uri`, `form-action`

---

## SECDEEP-15: External Resources

| Type | Count | Domains |
|------|-------|---------|
| Scripts | 3 (2 external) | yandex.ru, yastatic.net |
| Styles | 3 (2 external) | fonts.googleapis.com |

**Finding:** External resources from Yandex and Google without SRI hashes.

---

## Recommendations

### Critical (Immediate)
1. **Add HSTS header:** `Strict-Transport-Security: max-age=31536000; includeSubDomains`
2. **Remove 'unsafe-eval' from CSP:** Risk of code execution
3. **Add SRI hashes** to external scripts (yandex.ru, yastatic.net)

### High (Within 1 week)
4. **Add missing CSP directives:** `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`
5. **Remove 'unsafe-inline' from style-src:** Use nonce or hash-based CSP

### Medium (Within 1 month)
6. **Add X-Content-Type-Options: nosniff**
7. **Add Referrer-Policy: strict-origin-when-cross-origin**
8. **Hide Server header:** Remove `Server: nginx/1.24.0`

---

## Score

| Category | Score |
|----------|-------|
| SSL/TLS | 8/10 |
| Headers | 4/10 |
| XSS Protection | 9/10 |
| Injection | 10/10 |
| Cookies | N/A (none) |
| **Overall** | **7/10** |

---

*Report generated by OpenWeb Security Scanner v1.6.2*

import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class BrokenLinksTool {
  name = "broken_links";

  async execute(args) {
    const maxChecks = args.maxChecks || 50;
    const tab = await getActiveTab();
    await attach(tab.id);

    

    const hrefResult = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const links = [...document.querySelectorAll('a[href]')];
        const unique = [...new Set(links.map(a => a.href).filter(h => h.startsWith('http')))];
        return unique.slice(0, ${maxChecks});
      })()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (hrefResult.exceptionDetails) {
      throw new Error(`broken_links: ${hrefResult.exceptionDetails.text}`);
    }

    const urls = hrefResult.result?.value || [];
    if (urls.length === 0) return { checked: 0, broken: [], redirects: [], ok: [] };

    

    const checkResult = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const urls = ${JSON.stringify(urls)};
        return Promise.all(urls.map(async (url) => {
          const external = new URL(url).origin !== location.origin;
          try {
            const response = await fetch(url, { method: 'HEAD', mode: external ? 'no-cors' : 'same-origin', signal: AbortSignal.timeout(10000) });
            if (external) return { url, unverified: true };
            return { url, status: response.status, ok: response.ok, redirected: response.redirected };
          } catch (err) {
            return { url, status: 0, ok: false, error: err.message || 'Network error' };
          }
        }));
      })()`,
      returnByValue: true,
      awaitPromise: true,
    });

    if (checkResult.exceptionDetails) {
      throw new Error(`broken_links: ${checkResult.exceptionDetails.text}`);
    }

    const results = checkResult.result?.value || [];
    const unverified = results.filter(r => r.unverified);
    const checked = results.filter(r => !r.unverified);

    return {
      checked: checked.length,
      broken: checked.filter(r => !r.ok && r.status !== 0).map(r => ({ url: r.url, status: r.status })),
      redirects: checked.filter(r => r.redirected).map(r => r.url),
      networkErrors: checked.filter(r => r.status === 0).map(r => ({ url: r.url, error: r.error })),
      ok: checked.filter(r => r.ok && !r.redirected).length,
      // other sites do not let a page read their status; they responded
      reachableExternal: unverified.length,
    };
  }
}

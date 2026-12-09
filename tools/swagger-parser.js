import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class SwaggerParserTool {
  name = "swagger_parser";

  async execute(args) {
    const tab = await getActiveTab();
    await attach(tab.id);

    

    const urlResult = await sendCommand("Runtime.evaluate", {
      expression: "document.querySelector('link[rel=\"swagger\"]')?.href || document.querySelector('script[src*=\"swagger\"]')?.src || null",
      returnByValue: true,
      awaitPromise: false,
    });

    const origin = new URL(tab.url).origin;
    const candidates = [
      urlResult.result?.value,
      ...["/swagger/v1/swagger.json", "/openapi.json", "/swagger.json", "/v3/api-docs", "/v2/api-docs", "/api-docs"].map(p => origin + p),
    ].filter(Boolean);

    const specResult = await sendCommand("Runtime.evaluate", {
      expression: `(async () => {
        for (const url of ${JSON.stringify(candidates)}) {
          try {
            const response = await fetch(url);
            if (!response.ok) continue;
            const spec = await response.json();
            if (spec.paths) return { url, spec };
          } catch (e) { /* not a spec, try the next one */ }
        }
        return null;
      })()`,
      returnByValue: true,
      awaitPromise: true,
    });

    if (specResult.exceptionDetails) {
      throw new Error("swagger_parser: " + specResult.exceptionDetails.text);
    }

    const found = specResult.result?.value;
    if (!found) throw new Error("swagger_parser: no OpenAPI spec found at " + candidates.join(", "));
    const { spec, url: swaggerUrl } = found;

    const endpoints = [];
    const paths = spec.paths || {};
    for (const [path, methods] of Object.entries(paths)) {
      for (const [method, info] of Object.entries(methods)) {
        if (typeof info !== "object") continue;
        endpoints.push({
          method: method.toUpperCase(),
          path,
          summary: info.summary || "",
          description: info.description || "",
          tags: info.tags || [],
          parameters: (info.parameters || []).map(p => ({
            name: p.name,
            in: p.in,
            required: p.required || false,
            type: p.schema?.type || p.type || "string",
          })),
          responses: Object.keys(info.responses || {}),
        });
      }
    }

    return {
      url: swaggerUrl,
      title: spec.info?.title || "Unknown API",
      version: spec.info?.version || "?",
      description: spec.info?.description || "",
      server: (spec.servers || []).map(s => s.url),
      totalEndpoints: endpoints.length,
      endpoints: endpoints.slice(0, 100),
      schemas: Object.keys(spec.components?.schemas || {}),
    };
  }
}

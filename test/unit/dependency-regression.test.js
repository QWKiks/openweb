import { it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const expressRequire = createRequire(require.resolve("express"));

it("Express's qs handles comma arrays with a non-callable own toString", () => {
  // GHSA-6pq8-jhm2-2vcw: this input used to throw and terminate the request.
  const qs = expressRequire("qs");
  for (const toString of [false, null, {}, "value"]) {
    assert.doesNotThrow(() => qs.stringify({ values: [{ toString }] }, { arrayFormat: "comma" }));
  }
});

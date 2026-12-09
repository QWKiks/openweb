// In Firefox the promise-based namespace is "browser"; the code is written against "chrome".
if (typeof globalThis.browser?.runtime?.getBrowserInfo === "function") {
  globalThis.chrome = globalThis.browser;
}

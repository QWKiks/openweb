// Holds a port to the service worker so that Chrome does not suspend it. A separate file:
// the extension's content security policy does not allow inline scripts.
function connectPort() {
  const port = chrome.runtime.connect({ name: "keepalive" });
  const timer = setInterval(() => port.postMessage({ type: "ping" }), 20000);
  port.onDisconnect.addListener(() => {
    clearInterval(timer);
    setTimeout(connectPort, 1000);
  });
}
connectPort();

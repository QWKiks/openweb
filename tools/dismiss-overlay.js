import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class DismissOverlayTool {
  name = "dismiss_overlay";

  async execute() {
    const tab = await getActiveTab();
    await attach(tab.id);
    const result = await sendCommand("Runtime.evaluate", { expression: `(${dismiss})()`, returnByValue: true });
    if (result.exceptionDetails) throw new Error(`dismiss_overlay: ${result.exceptionDetails.text}`);
    const clicked = result.result.value;
    return { dismissed: clicked.length, clicked };
  }
}

// Runs in the page. It only presses buttons inside floating overlays, and only buttons whose
// whole label means "go away": never anything like confirm, continue, delete or buy.
function dismiss() {
  const REJECT = ["reject all", "reject", "decline", "decline all", "only necessary", "necessary only", "only essential", "отклонить", "отклонить все", "только необходимые"];
  const CLOSE = ["close", "dismiss", "no thanks", "not now", "×", "✕", "✖", "x", "закрыть", "не сейчас", "нет, спасибо"];
  // consent is only given on cookie banners
  const ACCEPT = ["accept", "accept all", "accept cookies", "accept all cookies", "allow all", "allow cookies", "agree", "i agree", "got it", "ok", "okay", "принять", "принять все", "согласен", "хорошо", "понятно"];
  const CONTAINERS = "[role=dialog],[role=alertdialog],[aria-modal=true],[id*=cookie i],[class*=cookie i],[id*=consent i],[class*=consent i],[id*=gdpr i],[class*=gdpr i],[class*=popup i],[class*=modal i],[class*=overlay i],[class*=banner i]";

  const norm = (s) => (s || "").replace(/\s+/g, " ").replace(/[.!]+$/, "").trim().toLowerCase();
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const floating = (el) => {
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      if (["fixed", "sticky"].includes(getComputedStyle(node).position) || node.matches("[aria-modal=true],dialog[open],[role=dialog],[role=alertdialog]")) return true;
    }
    return false;
  };

  const clicked = [];
  const handled = [];
  for (const box of document.querySelectorAll(CONTAINERS)) {
    if (handled.some((h) => h.contains(box)) || !visible(box) || !floating(box)) continue;
    const cookies = /cookie|consent|gdpr|куки/i.test(`${box.id} ${box.className} ${box.innerText.slice(0, 600)}`);
    const groups = cookies ? [REJECT, CLOSE, ACCEPT] : [REJECT, CLOSE];
    let best = null;
    for (const button of box.querySelectorAll("button,[role=button],a,input[type=button],input[type=submit]")) {
      if (!visible(button)) continue;
      const labels = [button.innerText, button.getAttribute("aria-label"), button.getAttribute("title"), button.value].map(norm).filter(Boolean);
      const rank = groups.findIndex((words) => labels.some((l) => words.includes(l)));
      if (rank >= 0 && (!best || rank < best.rank)) best = { button, rank, label: labels[0] };
    }
    if (!best) continue;
    best.button.click();
    handled.push(box);
    clicked.push(best.label.slice(0, 40));
  }
  return clicked;
}

import { getDebugger } from "../lib/firefox-debugger.js";
import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { getDialog, clearDialog, setAutoDialog } from "../lib/dialogs.js";

export class DialogTool {
  name = "dialog";

  async execute(args) {
    const cmd = args.cmd || "list";
    const tab = await getActiveTab();
    await attach(tab.id);

    switch (cmd) {
      case "list": {
        const dialog = getDialog(tab.id);
        return dialog ? { hasDialog: true, ...dialog } : { hasDialog: false };
      }
      case "handle": {
        const accept = args.accept ?? true;
        await sendCommand("Page.handleJavaScriptDialog", { accept, promptText: args.promptText || "" });
        clearDialog(tab.id);
        return { success: true, accepted: accept };
      }
      case "auto": {
        const accept = args.accept ?? true;
        setAutoDialog(tab.id, args.disable ? null : { accept, promptText: args.promptText || "" });
        if (getDebugger().isEmulated) {
          await sendCommand("OpenWeb.autoDialog", { enabled: !args.disable, accept, promptText: args.promptText || "" });
        }
        return args.disable ? { success: true, autoHandle: false } : { success: true, autoHandle: true, accept };
      }
      default:
        throw new Error(`dialog: unknown cmd "${cmd}". Use: list, handle, auto`);
    }
  }
}

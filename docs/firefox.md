# OpenWeb for Firefox Desktop

OpenWeb 1.8.0-beta.3 connects Firefox Desktop 140 or newer to your automation client. It requires the companion daemon and MCP server. The add-on ID is `openweb@qw8k.dev`. Use a separate browser profile for automation and connect only clients you trust.

## Installing or upgrading

1. Close your MCP client and stop the previous OpenWeb daemon. Install the matching [preview release](https://github.com/QWKiks/openweb/releases/tag/v1.8.0-beta.3) using the [setup instructions](../README.md).
2. In Firefox, open `about:addons`, choose the gear menu, then **Install Add-on From File…** and select the signed Firefox XPI. Updating your existing installation preserves settings. Confirm the permissions and restart the client. If the CLI is on PATH, run `openweb doctor`. Otherwise use the launcher path printed by setup.
3. The default daemon uses `ws://127.0.0.1:10086/ws`. If an older external address was blocked, open connection settings, enter the trusted server's `wss://` URL and check its origin before connecting. Changing the prefix only works if that server supports TLS. Chrome and Edge builds restrict the connection to the default local endpoint through their extension security policy.
4. Saved sets of tabs and site sessions from beta.2 lack privacy information. OpenWeb will refuse to restore them, even if they only contain ordinary tabs. Saving again replaces the corresponding snapshot. Restore site exports only in a normal tab on the same origin. To discard snapshots explicitly, send the `state` tool `{"scope":"tabs","cmd":"clear"}` and `{"scope":"all","cmd":"clear"}` separately. These actions delete your saved copies. They do not clear live browsing data. Check old daemon recordings, terminal logs and MCP client history separately if you previously used private windows.

## Privacy and permissions

The add-on connects automatically to the configured endpoint. The bundled daemon listens on loopback, checks extension origins and requires a token for controllers. Browser identification, protocol/version information, recording eligibility and heartbeats maintain the connection. When an ordinary page finishes loading, the extension sends an invalidation event without its address or title. It suppresses this event for private tabs.

Commands can read and change pages, navigate tabs, take screenshots, submit forms, run JavaScript in a page, inspect network traffic, and work with cookies and web storage. Results may include private messages, page addresses, entered values or login information. The endpoint and your MCP client receive requested results. An external endpoint or an AI client using a hosted model can transfer them off your device. Check that provider's data practices. The extension has no OpenWeb analytics endpoint. The companion may check for software updates independently.

| Permission | Use |
| --- | --- |
| Tabs, navigation, all sites | Find target tabs and frames, detect navigation and run page commands across user-selected sites. |
| Cookies | Read or change site cookies and save or restore ordinary login state on request. |
| Web request and blocking | Observe requests and apply user-defined network rules. Firefox preserves site security headers when merging mock response headers. |
| Storage and alarms | Keep settings and explicitly saved sessions, track connection state and schedule retries. |

The browser profile holds preferences, endpoint settings and saved snapshots until overwritten or cleared. Snapshots can include cookies and web storage in readable form. Keep private window access disabled unless needed. With access enabled, private tabs can answer commands. OpenWeb excludes them from saved tab sets and refuses to save their site state. The matching daemon skips command recordings for connections with private access or uncertain permissions. With ordinary access only, optional recording (`RECORDING=1`) can create sensitive JSONL files under `RECORD_DIR` or the working directory. When recording is enabled, full reports may also be written to openweb-scan-* folders in the system temporary directory. Delete them when no longer needed. Client logs, downloads and explicit exports have their own retention. Disable the extension to stop its connection. Remove it to clear its local extension storage.

[Source](https://github.com/QWKiks/openweb/tree/v1.8.0-beta.3) · [Support](https://github.com/QWKiks/openweb/issues) · [Security reports](../SECURITY.md) · [Reviewer instructions](firefox-review.md)

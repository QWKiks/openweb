class Openweb < Formula
  desc "Local browser automation daemon and MCP server for AI agents"
  homepage "https://github.com/QWKiks/openweb"
  url "https://github.com/QWKiks/openweb/releases/download/v1.8.0-beta.3/openweb-1.8.0-beta.3.tgz"
  sha256 "754438d18f1d98d6163648dcf9d716d48124a8a63f2f544bf06a46d0f4d65b14"
  version "1.8.0-beta.3"
  license "GPL-3.0-or-later"

  depends_on "node@22"

  def install
    libexec.install Dir["*"]
    (bin/"openweb").write <<~EOS
      #!/bin/bash
      exec "#{Formula["node@22"].opt_bin}/node" "#{libexec}/cli.js" "$@"
    EOS
  end

  service do
    run ["#{Formula["node@22"].opt_bin}/node", "#{opt_libexec}/src/daemon.js"]
    keep_alive true
    log_path var/"log/openweb.log"
    error_log_path var/"log/openweb.log"
  end

  def caveats
    <<~EOS
      Configure your AI clients and browser extension:
        openweb setup
      Check the authenticated browser connection:
        openweb doctor
      MCP starts the daemon automatically. For a login service:
        brew services start openweb
    EOS
  end

  test do
    assert_match "1.8.0-beta.3", shell_output("#{bin}/openweb --version")
  end
end

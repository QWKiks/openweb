class Openweb < Formula
  desc "Local browser automation daemon and MCP server for AI agents"
  homepage "https://github.com/QWKiks/openweb"
  url "https://github.com/QWKiks/openweb/releases/download/v1.7.2/openweb-1.7.2.tgz"
  sha256 "187617072c7edf6d1f2fd44445ce8c4e0f0c801b2d30e8a31ad57ff2fc215ee1"
  version "1.7.2"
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
    assert_match "1.7.2", shell_output("#{bin}/openweb --version")
  end
end

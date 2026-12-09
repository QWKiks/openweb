#!/bin/sh
# Starts the MCP server from wherever this repository lives.
exec node "$(dirname "$0")/../mcp/server.js" "$@"

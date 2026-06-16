#!/bin/bash
# Script to rotate OPENAI_API_KEY securely
# Usage: ./scripts/rotate-api-key.sh

set -e

ENV_FILE=".env"
ENV_EXAMPLE=".env.example"

echo "=== OpenAI API Key Rotation ==="
echo ""
echo "Current key is exposed in: $ENV_FILE"
echo ""

# Backup current .env
if [ -f "$ENV_FILE" ]; then
    cp "$ENV_FILE" "${ENV_FILE}.backup.$(date +%Y%m%d%H%M%S)"
    echo "✓ Backup created"
fi

# Generate placeholder for new key
echo ""
echo "Steps to rotate your API key:"
echo "1. Go to: https://platform.openai.com/api-keys"
echo "2. Delete the compromised key: sk-inv-I9RNR5n1UXPDlN8TjWHp2BBwIFd0Tz2O"
echo "3. Create a new API key"
echo "4. Update this file with the new key"
echo ""
echo "Press Enter when you have the new key ready..."
read -r

echo -n "Enter new OPENAI_API_KEY: "
read -r NEW_KEY

if [ -n "$NEW_KEY" ]; then
    # Update .env with new key
    sed -i '' "s/OPENAI_API_KEY=.*/OPENAI_API_KEY=$NEW_KEY/" "$ENV_FILE"
    echo "✓ API key updated in $ENV_FILE"
    echo ""
    echo "IMPORTANT: Also revoke the old key at https://platform.openai.com/api-keys"
else
    echo "✗ No key provided. Please update manually."
fi

echo ""
echo "Done. Restart the daemon to apply changes."

#!/bin/bash
set -e

echo "Removing dist..."
find packages -name node_modules -prune -o -name dist -type d -prune -exec rm -rf {} + 2>/dev/null || true

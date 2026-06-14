#!/bin/bash
cd "$(dirname "$0")"
PORT=8000

open_browser() {
  sleep 1 && open http://localhost:$PORT &
}

echo "Starting Ci vocabulary tool on http://localhost:$PORT"
echo "Press Ctrl+C to stop."
echo ""

open_browser

if command -v python3 &>/dev/null; then
  python3 -m http.server $PORT
elif command -v python &>/dev/null; then
  python -m SimpleHTTPServer $PORT
elif command -v npx &>/dev/null; then
  npx serve . -l $PORT
elif command -v php &>/dev/null; then
  php -S localhost:$PORT
else
  echo "ERROR: No server found. Install Python 3 from https://python.org and try again."
  read -p "Press enter to exit"
fi

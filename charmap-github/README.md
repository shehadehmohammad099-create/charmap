# CharMap — Chinese Vocabulary Relevance Tool

A web-based tool for Chinese language teachers to upload images of real-world texts and identify vocabulary by learning priority for Year 1 students.

## How to use

1. Open `index.html` in any modern browser (Chrome, Firefox, Edge, Safari).
2. Drag or click to upload a photo of a Chinese text — news article, poster, worksheet, etc.
3. Enter your Anthropic API key (get one at https://console.anthropic.com).
4. Click **Analyse vocabulary relevance**.

## Features

- **Analyse panel** — the extracted text is rendered with colour-coded character highlights. Click any character for pinyin, meaning, HSK level, and a teaching tip.
- **Heatmap panel** — every unique character shown as a cell; size = frequency in the text, colour = learning tier. Sort by frequency, tier, or alphabetically.
- **Vocabulary panel** — full sortable, searchable table of all characters. Click a row to jump to that character in the text.
- **Tier filter** — toggle tiers on/off in the sidebar to focus on specific priority levels.
- **Export CSV** — download the full vocabulary list as a spreadsheet.

## Tier system

| Tier | Description |
|------|-------------|
| 1 — Essential | Top ~300 most common characters; absolute Year 1 fundamentals |
| 2 — High value | Characters ranked 301–600; very useful for basic comprehension |
| 3 — Useful | Characters ranked 601–1000; helpful for reading in context |
| 4 — Advanced | Characters ranked 1001–2000; topic-specific |
| 5 — Specialist | Rare or domain-specific; not a Year 1 priority |

## API key

Your API key is used only in your browser to call the Anthropic API. It is never stored or sent anywhere else. You can get a key at https://console.anthropic.com.

## Requirements

- Modern browser with internet access (for Google Fonts and the Anthropic API).
- No server or installation required — open `index.html` directly.

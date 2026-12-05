# Kiryana Agent — HackShpere Round 2

Agentic WhatsApp-style order taking + shop operations for a kiryana/wholesale store.
Flask + PostgreSQL + Gemini, with a 3D animated UI (Three.js).

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python app.py          # http://localhost:5000
```

`.env` needs `GEMINI_API_KEY` (optional `GEMINI_BACKUP`, `GEMINI_MODEL`) and `DATABASE_URL`.
All tables live in the `shop` schema of that database.

## Inputs (nothing hardcoded)

| File | What |
|---|---|
| `data/catalog.csv` | Catalog & stock — same columns as the brief (`Bulk Rule` / `Stock` text parsed in code) |
| `data/customers.json` | Customers, credit limit, balance, past orders |
| `data/daily_prices.csv` | Today's price overrides |
| `data/practice_messages.json` | Practice messages (chips in the chat UI) |
| `config/rules.json` | Unit words (dedh=1.5, paao=250 g, darjan=12), thresholds |

New judging files can be loaded from **Owner Dashboard → Load input files**; a messages stream (JSON list
of `{from, text}`) can be replayed from the same panel.

## Architecture

```
message (text | voice | photo)
  → duplicate guard (code, 2-min window)
  → Gemini: speech-to-text / OCR, language detection, JSON {item, quantity, unit, brand, confidence}
  → unit normalizer (code)          → customer memory ("same as last time")
  → item matcher: alias + fuzzy + LLM English gloss, ranked by history, owner corrections first
  → risk checks (code): quantity sanity, unit conflict, new-number credit, credit limit, complaints → owner
  → stock & price engine (code): live stock, substitutes + exact Rs diff, bulk rules, daily price
  → dialogue: ONE question at a time, never guesses money details
  → order state: needs_clarification → new → packed → delivered
     edits before packed: affected lines only, v2 highlighted; after packed: owner decision
  → outputs: EN/UR PDF invoice, WhatsApp confirmation, stock CSV, sales & credit ledger CSV
every step → traces table (Trace tab), with real Gemini token counts
```

- `shop/ai.py` — only place an LLM is used (language).
- `shop/engine.py` — all math: units, pricing, stock, credit, risk, ledger.
- `shop/bot.py` — conversation state machine, edits, owner decisions, learning from corrections.
- `shop/invoice.py` — PDF invoices (English / Urdu RTL, changed lines highlighted).

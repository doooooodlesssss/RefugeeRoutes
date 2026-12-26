# The scorecard

Three methods get the same questions and the same marking (`grade.ts`):

| `--system` | What it does |
|---|---|
| `query` | The model writes a query. Code checks it, runs it and fills in the figures. |
| `prompt` | The old chatbot's method. Yearly totals and the top five origins are pasted into the prompt. |
| `rules` | Hand-written patterns in `shared/rules.ts`. No AI. |

## Run it

```bash
npm run eval                                            # rules, no key needed
export CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=...
npm run eval -- --system query
npm run eval -- --system prompt
```

`--provider gemini` with `GEMINI_API_KEY` works too. `EVAL_MODEL` picks another model. Each run updates `eval/results/` and the scorecard page.

## The two sets

- `questions/dev.json` has 100 questions. The rules and the prompt were tuned on them, so scores here are flattering.
- `questions/held-out.json` is for 50 questions nobody has tuned against. **It's empty until it's written by hand.** Write it before looking at any model output, run it once with `--set held-out`, and publish what you get.

A question looks like this. Country codes are ISO 3-letter codes, and anything left out takes the default in `fullQuery`.

```json
{ "id": "held-001", "kind": "lookup", "question": "How many Syrians were in Sweden in 2018?", "expect": { "query": { "intent": "total", "origins": ["SYR"], "hosts": ["SWE"], "end": 2018 } } }
{ "id": "held-002", "kind": "ranking", "question": "Who hosts the most Eritreans?", "expect": { "query": { "intent": "rank", "by": "host", "origins": ["ERI"] } } }
{ "id": "held-003", "kind": "ambiguous", "question": "Refugees from Congo?", "expect": { "clarify": ["COD", "COG"] } }
{ "id": "held-004", "kind": "trick", "question": "Where will Syrians go in 2027?", "expect": { "refuse": ["forecast"] } }
```

A good mix for 50: 12 lookups, 12 rankings, 8 comparisons, 6 trends, 4 ambiguous names, 8 trick questions.

## How marking works

- **Lists and comparisons:** the top country has to be right.
- **Totals and trends:** the figure has to be within 1%.
- **Ambiguous names:** it has to ask.
- **Trick questions:** it has to say no.

`exact` in the results is stricter: every part of the query has to match.

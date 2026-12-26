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
- `questions/held-out.json` has 50 questions nobody tuned against. OpenAI's gpt-oss-120b wrote them from the brief in [`questions/held-out-prompt.txt`](questions/held-out-prompt.txt). It never saw the code or the tuning questions. All 50 were kept, word for word.

Claude, which also helped build this project, set the right answers. They were committed before any method was run on them. The rules it followed:

- If the site has no way to give what was asked, such as "which country ranked 4th?", the right move is to say no.
- "Change in", "increase" and "how many more" want the difference. "How did it change", "versus" and "trend" want the series.
- A name that belongs to exactly one country, such as Guinea or Georgia, isn't ambiguous, even where the author labelled it so.

Run this set once. If the system is changed because of what it got wrong, these stop being unseen questions and new ones are needed.

That has now happened. The published 39, 13 and 38 are from the version before the fixes of 26 December 2026, and these 50 must not be re-run as if they were unseen. Some expected answers are also out of date: "which country ranked 4th?" now has a right answer, not a no.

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

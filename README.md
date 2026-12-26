# RefugeeRoutes

A refugee map that answers questions in plain English, shows the figures behind every answer, and shows who the usual count leaves out.

**Live site: [refugee-routes.pages.dev](https://refugee-routes.pages.dev)**

![The map with the missing groups switched on](docs/map.jpg)

## Why it exists

UNHCR lists 1,097 Venezuelan refugees in Colombia. It also lists 2,810,778 Venezuelans there as "other people in need of international protection". Both are correct, but a map that only draws refugees shows Colombia as nearly empty.

Add that group, and the Palestine refugees counted by UNRWA, and the 2025 total goes from 28.5 million to 41.6 million. One switch on the map does it.

## What it does

- **Map:** where people are from and where they live now, for 2000 to 2025.
- **Who's missing:** a switch that adds the groups counted under other names.
- **Who carries the most:** host countries ranked by number, by population and by income. Germany hosts the most refugees. Lebanon hosts the most for its size.
- **Ask a question:** "Which countries took in the most Sudanese people since 2023?"
- **Scorecard:** how often the answers are right, and every one that isn't.

## How a question gets answered

```mermaid
flowchart LR
  Q[Question] --> M[AI model writes a query]
  Q -. AI unavailable .-> R[Fixed rules write a query]
  M --> C{Code checks it}
  R --> C
  C -->|unclear name| A[Ask which one]
  C -->|can't be answered| N[Say no, and why]
  C -->|valid| D[Run it on the data]
  D --> S[Code writes the sentence]
```

The model never writes a figure. It returns a small query with nowhere to put one, and it never sees the data. Code then checks the query:

- The countries and years must match the ones in the question.
- "Congo" gets a question back, even if the model picked one.
- Questions about the future get a no, even if the model tried.

The checks are in [`shared/query.ts`](shared/query.ts) and the answers in [`shared/answer.ts`](shared/answer.ts).

## Does it work?

| Method | 50 unseen questions | 100 tuning questions |
|---|---|---|
| AI writes a query | 39 | 96 |
| Old chatbot's method | 13 | 19 |
| Fixed rules, no AI | 38 | 99 |

The prompt, the checks and the rules were tuned on those 100 questions, so 96 and 99 are flattering. The old chatbot's method was not tuned. The fair test is the unseen column.

Another AI model wrote the unseen questions from a description of the data, without seeing the code or the tuning questions. The answers were committed before the one run. On them the AI is well ahead of the old method, but only one question ahead of the fixed rules. It does best on lookups (11 of 12), ambiguous names (4 of 4) and questions it should refuse (8 of 8). It does worst on change over time (2 of 6) and on requests the site has no way to answer, such as "which country ranked 4th?".

These scores are from before a round of fixes on 26 December 2026. The site now answers "4th" and "per person" questions, counts people the refugee total misses when a question is about people, and says no to places it has no figures for. Some of those faults showed up in the unseen questions, so they can't give a fair score any more. The table stays as it was until there are new ones.

Both AI rows use Gemma 4 26B on Cloudflare Workers AI. It replaced Llama 3.1 8B, which got 78 on the same 100 questions with the earlier prompt and checks. On the tuning set, the old method got all 16 trick questions right, but only 3 of the other 84, because five countries and yearly totals can't answer most questions. [`eval/README.md`](eval/README.md) explains the marking and how to run it.

## Data

119,647 rows from UNHCR's public API, covering 8,975 pairs of countries. `npm run data:update` downloads it, rebuilds it and runs 330 checks against UNHCR's own totals and its [Global Trends 2025 report](https://www.unhcr.org/sites/default/files/2026-06/global-trends-report-2025.pdf). If one fails, nothing is published. A monthly job does the same and opens a pull request when figures change.

UNHCR corrects old years, so every version is kept. When any figure differs, the update saves a numbered copy in [`public/data/versions`](public/data/versions) with a list of exactly which figures changed, and what they were before. Each version has a fingerprint of its figures, and the tests check every saved copy against it. A failed check or a run that stops halfway leaves the old version in place. The [Changes page](https://refugee-routes.pages.dev/?view=changes) shows it all.

UNHCR's API also returns mid-year counts labelled as a full year. The download skips them, because comparing June with December would invent a change.

## Decisions

- **No database.** The whole dataset is 332 KB compressed, so the browser holds it. I timed five queries on 119,647 rows. MongoDB took about 24 ms without indexes, 0.3 to 5.7 ms with them, and this code took under 0.3 ms. Run it yourself with `npm run bench`.
- **No forecast.** I tested two. Between 2015 and 2025, 53 country pairs went from under 1,000 refugees to over 5,000 in one year, and the trend line saw none of them coming. Run `npm run forecast`.
- **No route lines.** The data has where people are from and where they live, not how they travelled.
- **No "arrivals".** A change in a yearly count also includes returns, births, deaths and corrections. Answers say so.

## Run it

You need Node 22.18 or newer.

```bash
npm install
npm run dev
```

In development, questions are read by the fixed rules. To run the AI too:

```bash
npm run build
npx wrangler pages dev
```

| Command | What it does |
|---|---|
| `npm test` | Tests the data, saved versions, country names, query checks and answers |
| `npm run eval` | Scores the question answering |
| `npm run bench` | Times the queries. Needs MongoDB: `docker run --rm -p 27017:27017 mongo:8` |
| `npm run data:update` | Downloads, rebuilds and checks the data |

## Put it online

It runs on Cloudflare Pages. Pushing to GitHub doesn't publish it; this does:

```bash
npm run build
npx wrangler pages deploy dist --project-name refugee-routes --branch main
```

 [`wrangler.toml`](wrangler.toml) turns on Workers AI. On the free plan, requests fail once the daily allowance is used, and the site switches to the fixed rules.

## Layout

```
pipeline/   download, build, check and version the data
shared/     data, country names, query checks, answers (used by everything below)
src/        the site
functions/  the one server function, which asks the AI for a query
eval/       questions, marking and results
bench/      MongoDB comparison
```

## Credits

- Built by [doooooodlesssss](https://github.com/doooooodlesssss).
- The first version had a chatbot by [kapish19](https://github.com/kapish19). It's on the [`chatbot`](https://github.com/doooooodlesssss/RefugeeRoutes/tree/chatbot) branch, and its method is the baseline on the scorecard.
- Figures: [UNHCR Refugee Data Finder](https://www.unhcr.org/refugee-statistics/), including UNRWA's counts. Population and income: [World Bank](https://data.worldbank.org/). Map shapes: Natural Earth.

This project isn't affiliated with UNHCR. Borders and names on the map don't imply any opinion on the status of a territory.

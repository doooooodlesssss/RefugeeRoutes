# RefugeeRoutes

A refugee map that answers questions in plain English, shows the figures behind every answer, and shows who the usual count leaves out.

**Live site: [refugee-routes.pages.dev](https://refugee-routes.pages.dev)**

[![Watch the demo: the map with the missing groups switched on](docs/demo.jpg)](https://refugee-routes.pages.dev/demo.mp4)

**[Watch the one-minute demo](https://refugee-routes.pages.dev/demo.mp4)**, with a computer voiceover and captions. The revised figure in it is made up, to show how alerts work.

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

## Saved answers

"Save this answer" gives an answer its own link. It records the question, the figure, the source and the data version, and it never changes, even after UNHCR revises the figure.

- **The server works out the figure itself.** The browser sends the question, the query and the version. The server runs the same checks and answer code (`shared/`) on figures from the database, so nobody can save a made-up number. The query must be the fixed rules' own reading of the question, or one the AI gave and the server signed, so nobody can pair a question with another answer. If the AI and the rules disagree, the saved answer says so. The tests compare it with the browser on all 150 questions.
- **Every version is in the database.** Each row holds one group and pair of countries, with its years, and says which versions it is good for. A revision only writes the rows it changes. Totals are stored ready-made, so an answer reads a few hundred rows at most, always through an index.
- **Nothing about people.** An answer holds no refugee records, and nothing about who saved it. Saved questions are public, so they can only use words the site knows. That keeps out names, phone numbers and links.
- **Limits.** 1,000 new answers a day, so one busy day can't use up the free database. The same answer saved twice gets the same link.

I chose Cloudflare D1 (SQLite) because it runs beside the site, needs no other account, and stops at its free limit instead of charging. It allows 100,000 rows written a day. One row for each figure would have needed about 600,000 with indexes. This layout needs about 37,000 for the first version.

| Request | What it does |
|---|---|
| `POST /api/answers` | Saves an answer. Takes `question`, `query` and `version` |
| `GET /api/answers/:id` | Reads one back |

## Accounts, teams and reports

Signed-in people can put saved answers in a report, keep it private, work on it with a team, or share it with a link.

| | Owner | Editor | Viewer | Anyone with the shared link |
|---|---|---|---|---|
| Read a team's reports | Yes | Yes | Yes | Only that report |
| Add, change and share reports | Yes | Yes | No | No |
| Delete reports, manage people | Yes | No | No | No |

A personal report has one owner and nobody else can open it. People without access get "not found", so they can't tell whether a report exists.

- **Passkeys, not passwords.** Sign-in uses the fingerprint, face or PIN that unlocks a device. The site stores a name the person picks and the public half of the passkey. It never asks for an email. A recovery code, shown once, gets someone back in after losing a device. [SimpleWebAuthn](https://simplewebauthn.dev) checks the signatures.
- **No free text in reports.** A note about one refugee could put them in danger if it leaked, so there is nowhere to write one. Titles can only use words the site knows.
- **Rules live in the database writes.** Each write checks the person's role as it happens, so someone removed a moment ago can't finish a change. The tests try every role against every action.
- **Unfinished sign-ins take no room.** Each challenge is signed and sent to the browser, not stored, so nobody can fill up a waiting list. Used ones are kept until they expire, so each works once.
- **Secrets are stored as fingerprints.** Session tokens, recovery codes and invitation links are hashed. A shared report's link isn't, so its editors can copy it again.
- **Two people can edit safely.** Saving over someone else's newer version is refused.
- **Risky changes ask again.** Deleting an account, adding a passkey or getting a new recovery code needs the passkey used in the last ten minutes.

## When a figure changes

UNHCR revises its numbers. When a new version arrives, everyone with an affected report is told "The figure in your report changed", with the figure before and now. Editors can swap in the new one. Readers of a shared report see the change too.

A scheduled job ([`server/alerts.ts`](server/alerts.ts)) runs every minute:

1. It takes the reports that haven't been checked against the newest version, up to 200 at a time.
2. It works out each answer on both versions, with today's code. A change to the wording of answers can't look like a change to a figure.
3. Every report whose answers are all checked is finished together: everyone who can open it is alerted and it is marked done, in one transaction. Reports with nothing to check don't hold anyone up.

**Each person is told once, even if the job stops halfway.** Nothing is remembered between runs except what's in the database, so the next run carries on. The alert's key is the person, report and version, so a second one can't exist. If an outdated answer is added later, the same alert becomes unread again and shows only that change. The tests stop the job before and after every database call, and always end with the same alerts.

- **An answer that can't be checked** is tried five times. Then the others go ahead, and the report says which figure to check.
- **Several versions at once** give one alert, not one each.
- **On the site only.** There are no emails, because the site doesn't have any addresses.
- **Three answers a run,** to stay inside Cloudflare's free limits. That is about 4,000 a day.

## Running it

The site explains its choices, limits and weak spots on [How it's built](https://refugee-routes.pages.dev/?view=design).

- **Tests.** Every pull request runs the unit tests, and a real Chrome that signs up with a passkey, builds and shares a report, publishes a made-up revision and follows the alert.
- **Limits for each visitor** ([`server/limits.ts`](server/limits.ts)), on top of the daily limits for the whole site. IP addresses are never stored. Each is scrambled with a random key that is deleted when the day ends. During that day, someone with access to the database could test whether a given address had visited.
- **Error tracking** ([`server/errors.ts`](server/errors.ts)). Errors on the server, in the job and in visitors' browsers are recorded by kind, without anything people typed. `npm run errors` lists them.
- **An hourly check.** A GitHub job reads `/api/health`. If the site is down, the alerts job is late or something new broke, the run fails and GitHub emails the owner. GitHub turns off scheduled jobs in a public repo after 60 days without a commit.
- **A load test** ([`load/run.ts`](load/run.ts)). It sends requests on a fixed schedule and times each from when it was due, so a slow site can't hide. The published results are from before the visitor limits. Run against the live site now, "Work out an answer" is turned away after 60 requests, which the results count as failed.

## Moving the site

Passkeys belong to one web address. Moving the site to a new domain would lock people out until they use a recovery code there.

## Decisions

- **No database for the map.** The whole dataset is 332 KB compressed, so the browser holds it. I timed five queries on 119,647 rows. MongoDB took about 24 ms without indexes, 0.3 to 5.7 ms with them, and this code took under 0.3 ms. Run it yourself with `npm run bench`.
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
npm run db:load
npm run build
npx wrangler pages dev
```

| Command | What it does |
|---|---|
| `npm test` | Tests the data, saved versions, country names, query checks, answers, and who can see and edit what |
| `npm run test:browser` | Follows a figure through the whole site in Chrome |
| `npm run demo` | Records the demo video again, on a Mac with Chrome |
| `npm run load` | Sends the live site 3,840 requests and times them. This uses up some of the free daily allowance |
| `npm run errors` | Lists what has gone wrong on the live site |
| `npm run eval` | Scores the question answering |
| `npm run bench` | Times the queries. Needs MongoDB: `docker run --rm -p 27017:27017 mongo:8` |
| `npm run data:update` | Downloads, rebuilds and checks the data |
| `npm run db:load` | Adds new data versions to the database on this computer. Add `-- --remote` for the live one |

## Put it online

It runs on Cloudflare Pages. Pushing to GitHub doesn't publish it; this does. The database goes first, so the site never needs a table or a version that isn't there:

```bash
npm run db:load -- --remote
npx wrangler deploy -c jobs/wrangler.toml   # only when the job changes
npm run build
npx wrangler pages deploy dist --project-name refugee-routes --branch main
```

 [`wrangler.toml`](wrangler.toml) turns on Workers AI. On the free plan, requests fail once the daily allowance is used, and the site switches to the fixed rules.

## Layout

```
pipeline/   download, build, check and version the data
shared/     data, country names, query checks, answers (used by everything below)
src/        the site
functions/  the web addresses: ask the AI for a query, save and read answers
server/     saved answers, accounts, teams and reports
jobs/       the scheduled job that sends alerts
migrations/ the database tables
eval/       questions, marking and results
bench/      MongoDB comparison
e2e/        the test in a real browser
load/       the load test
```

## Credits

- Built by [doooooodlesssss](https://github.com/doooooodlesssss).
- The first version had a chatbot by [kapish19](https://github.com/kapish19). It's on the [`chatbot`](https://github.com/doooooodlesssss/RefugeeRoutes/tree/chatbot) branch, and its method is the baseline on the scorecard.
- Figures: [UNHCR Refugee Data Finder](https://www.unhcr.org/refugee-statistics/), including UNRWA's counts. Population and income: [World Bank](https://data.worldbank.org/). Map shapes: Natural Earth.

This project isn't affiliated with UNHCR. Borders and names on the map don't imply any opinion on the status of a territory.

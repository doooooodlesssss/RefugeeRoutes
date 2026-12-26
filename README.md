# RefugeeRoutes

A dashboard for exploring global refugee and displacement data from 2000 to 2024, with a companion chatbot that answers questions and writes PDF reports.

## What's in it

- **Dashboard:** six charts showing where refugees live, where they come from, the largest routes, internal displacement and asylum seekers. Pick any year.
- **Historic Trends:** displacement and returns from 2000 to 2024.
- **Chat:** a link to the [migration chatbot](https://migrationbot.streamlit.app/), a Streamlit app whose code is on the [`chatbot` branch](https://github.com/doooooodlesssss/RefugeeRoutes/tree/chatbot).

## Data

[`server/data/data.json`](server/data/data.json) has 113,303 rows. Each row is one year, one country of asylum and one country of origin, with counts of refugees, asylum seekers, internally displaced people (IDPs), returns and stateless people.

The data comes from UNHCR. The web app uses a small summary of it, `client/src/data/summary.json`. If you change the dataset, run `npm run data` inside `client` to rebuild the summary.

## Tech

| Part | Built with |
|---|---|
| Web app | React 19, TypeScript, Vite, Material UI, Redux Toolkit |
| Charts | Recharts |
| Chatbot | Python, Streamlit, MongoDB, Google Gemini, ReportLab |
| Hosting config | Firebase Hosting |

## Run the web app

You need Node.js 20 or newer.

```bash
git clone https://github.com/doooooodlesssss/RefugeeRoutes.git
cd RefugeeRoutes/client
npm install
npm run dev
```

You don't need a database.

To make a production build, run this inside `client`:

```bash
npm run build
```

## Run the chatbot

The chatbot reads from a MongoDB collection named `coll`, with the same fields as `data.json`.

```bash
git checkout chatbot
pip install -r requirements.txt
```

Create a `.env` file in the project root:

```
MONGO_URI=your-mongodb-connection-string
DB_NAME=your-database-name
GOOGLE_AI_KEY=your-google-ai-key
```

Then start it:

```bash
streamlit run app.py
```

Never commit `.env`. It's already in `.gitignore`.

## Project structure

```
client/     React web app
  src/scenes/       pages: dashboard, predictions (Historic Trends), navbar
  src/components/   shared pieces, including the charts
  scripts/          builds the data summary
server/     the dataset, plus an optional Express API the web app doesn't use
```

## Contributors

- [doooooodlesssss](https://github.com/doooooodlesssss)
- [kapish19](https://github.com/kapish19) (chatbot)

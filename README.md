# RefugeeRoutes

A dashboard for exploring global refugee and displacement data from 2000 to 2024, with a companion chatbot that answers questions and writes PDF reports.

## What's in it

- **Dashboard:** a grid of interactive charts, embedded from MongoDB Charts, with buttons to pick a year.
- **Historic Trends:** two full-width charts on their own page.
- **Chat:** a link to the [migration chatbot](https://migrationbot.streamlit.app/), a Streamlit app whose code is on the [`chatbot` branch](https://github.com/doooooodlesssss/RefugeeRoutes/tree/chatbot).

## Data

[`server/data/data.json`](server/data/data.json) has 113,303 rows. Each row is one year, one country of asylum and one country of origin, with counts of refugees, asylum seekers, internally displaced people (IDPs), returns and stateless people.

The data comes from UNHCR.

## Tech

| Part | Built with |
|---|---|
| Web app | React 19, TypeScript, Vite, Material UI, Redux Toolkit |
| Charts | MongoDB Charts embedding SDK |
| Chatbot | Python, Streamlit, MongoDB, Google Gemini, ReportLab |
| Hosting config | Firebase Hosting |

## Run the web app

You need Node.js 20 or newer. The charts SDK is listed in the root `package.json`, so install in both places:

```bash
git clone https://github.com/doooooodlesssss/RefugeeRoutes.git
cd RefugeeRoutes
npm install
cd client
npm install
npm run dev
```

The charts load from a hosted MongoDB Charts project, so you need an internet connection but no database of your own.

To make a production build, run this inside `client`:

```bash
npx vite build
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
  src/components/   shared pieces, including the MongoDB chart wrapper
server/     Express API (unused, see below) and the dataset
```

## Known issues

- **The Express server doesn't start.** `server/index.js` imports `data/data.js`, which isn't in the repo, and its models need `mongoose-currency`, which isn't in `package.json`. The web app doesn't use this server.
- **`npm run build` can fail** on a type error inside Vite's own type files. `npx vite build` skips the type check and works.

## Contributors

- [doooooodlesssss](https://github.com/doooooodlesssss)
- [kapish19](https://github.com/kapish19) (chatbot)

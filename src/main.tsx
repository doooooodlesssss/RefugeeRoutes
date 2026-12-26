import "@fontsource/hanken-grotesk/latin-500.css";
import "@fontsource/hanken-grotesk/latin-600.css";
import "@fontsource/newsreader/latin-400.css";
import "@fontsource/newsreader/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Broken } from "./components/Broken.tsx";
import { report, watchForErrors } from "./errors.ts";

watchForErrors();
createRoot(document.getElementById("root")!, { onCaughtError: report }).render(<StrictMode><Broken><App /></Broken></StrictMode>);

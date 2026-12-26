// What the demo says, scene by scene. Captions show the text; `say` holds spoken versions of numbers and names where they differ.
export const VOICE = process.env.DEMO_VOICE ?? "Samantha", RATE = 172;
export const SCENES = [
  { id: "gap", lines: ["This map shows where the world’s refugees live.", "It’s missing 13 million people."] },
  { id: "switch", lines: ["UNHCR counts 1,097 Venezuelan refugees in Colombia.", "It lists another 2.8 million Venezuelans there under a different name.", "One switch puts them on the map."],
    say: ["The U N refugee agency counts about eleven hundred Venezuelan refugees in Colombia.", "It lists another two point eight million Venezuelans there, under a different name.", "One switch puts them on the map."] },
  { id: "ask", lines: ["Ask a question in plain English.", "An AI model turns it into a small query, but it never writes a number.", "Code checks the query, runs it on the data, and shows the rows behind the answer."],
    say: ["Ask a question in plain English.", "An A I model turns it into a small query, but it never writes a number.", "Code checks the query, runs it on the data, and shows the rows behind the answer."] },
  { id: "carry", lines: ["Germany hosts the most refugees.", "For its population, Lebanon hosts far more."] },
  { id: "save", lines: ["It’s built for journalists and NGOs.", "Save an answer with its source, and add it to a report you can share."],
    say: ["It's built for journalists and N G Os.", "Save an answer with its source, and add it to a report you can share."] },
  { id: "alert", note: "Made-up revision, for this demo", lines: ["If UNHCR later revises that figure, everyone who can open the report is alerted once.", "They see the number before, and the number now."],
    say: ["If the U N later revises that figure, everyone who can open the report is alerted, once.", "They see the number before, and the number now."] },
  { id: "score", lines: ["On 50 questions it had never seen, the AI got 39 right.", "The old chatbot’s method got 13. Every miss is published."],
    say: ["On fifty questions it had never seen, the A I got thirty nine right.", "The old chatbot's method got thirteen. Every miss is published."] },
  { id: "end", lines: ["Try it at refugee-routes.pages.dev"], say: ["Try it yourself, at refugee dash routes, dot pages, dot dev."] },
];

import { useEffect, useRef, useState, type FormEvent } from "react";
import { explainRefusal, formatNumber, GROUP, runQuery, type Answer } from "../../shared/answer.ts";
import type { Dataset } from "../../shared/data.ts";
import type { CountryNames } from "../../shared/names.ts";
import { MAX_QUESTION } from "../../shared/prompt.ts";
import type { Query } from "../../shared/query.ts";
import { ask, type Asked } from "../ask.ts";
import { SaveAnswer } from "./SaveAnswer.tsx";

const EXAMPLES = [
  "How many Venezuelans are in Colombia?",
  "Which countries took in the most Sudanese people since 2023?",
  "Did Uganda or Germany host more refugees in 2020?",
];

type Props = { data: Dataset; names: CountryNames; question: string; onAsk: (question: string) => void; onQuery: (query: Query, answer: Answer) => void };

export function AskBar({ data, names, question, onAsk, onQuery }: Props) {
  const [text, setText] = useState(question);
  const [reply, setReply] = useState<{ question: string; asked: Asked; answer: Answer | null } | null>(null);
  const tellMap = useRef(onQuery);
  useEffect(() => { tellMap.current = onQuery; });

  useEffect(() => {
    setText(question);
    if (!question) { setReply(null); return; }
    const stop = new AbortController();
    ask(question.slice(0, MAX_QUESTION), data, names, stop.signal).then((asked) => {
      const answer = asked.result.kind === "query" ? runQuery(asked.result.query, data) : null;
      setReply({ question, asked, answer });
      if (asked.result.kind === "query" && answer) tellMap.current(asked.result.query, answer);
    }).catch(() => undefined);
    return () => stop.abort();
  }, [question, data, names]);

  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) onAsk(text.trim()); };
  const waiting = question !== "" && reply?.question !== question;

  return (
    <section className="ask" aria-label="Ask a question">
      <form onSubmit={submit}>
        <label htmlFor="question">Ask the data a question</label>
        <div className="ask-row">
          <input id="question" name="question" type="text" autoComplete="off" enterKeyHint="search" maxLength={MAX_QUESTION} value={text} placeholder="How many Syrians were living in Germany in 2016?" onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn btn-primary">Ask</button>
        </div>
      </form>
      {!question && (
        <ul className="examples" aria-label="Example questions">
          {EXAMPLES.map((q) => <li key={q}><button type="button" className="link" onClick={() => onAsk(q)}>{q}</button></li>)}
        </ul>
      )}
      <div aria-live="polite" aria-busy={waiting}>
        {waiting && <p className="answer-wait">Reading the question</p>}
        {!waiting && reply && <Reply reply={reply} data={data} onAsk={onAsk} />}
      </div>
    </section>
  );
}

function Reply({ reply: { question, asked, answer }, data, onAsk }: { reply: { question: string; asked: Asked; answer: Answer | null }; data: Dataset; onAsk: (q: string) => void }) {
  const { result, readBy, raw, signature } = asked;
  const clear = <button type="button" className="link" onClick={() => onAsk("")}>Clear</button>;
  if (result.kind === "clarify") {
    return (
      <div className="answer">
        <p className="answer-line">Which {result.word} do you mean?</p>
        <div className="answer-actions">
          {result.options.map((iso) => (
            <button key={iso} type="button" className="btn" onClick={() => onAsk(question.replace(new RegExp(`(the )?${result.word}`, "i"), data.name(iso)))}>{data.name(iso)}</button>
          ))}
          {clear}
        </div>
      </div>
    );
  }
  if (result.kind === "refuse" || !answer) {
    return <div className="answer"><p className="answer-line">{explainRefusal(result.kind === "refuse" ? result.reason : "not_understood", data, result.kind === "refuse" ? result.detail : undefined)}</p>{clear}</div>;
  }
  return (
    <div className="answer">
      <p className="answer-line">{answer.sentence}</p>
      {answer.notes.map((note) => <p key={note} className={note.startsWith("This leaves out") ? "answer-note answer-missing" : "answer-note"}>{note}</p>)}
      <div className="answer-actions">
        <details>
          <summary>Show the rows behind this</summary>
          <Evidence query={result.query} answer={answer} data={data} readBy={readBy} />
        </details>
        <SaveAnswer key={question} question={question} query={raw} signature={signature} version={data.version} />
        {clear}
      </div>
    </div>
  );
}

function Evidence({ query, answer, data, readBy }: { query: Query; answer: Answer; data: Dataset; readBy: Asked["readBy"] }) {
  const changed = query.measure === "change";
  const names = (isos: string[]) => isos.map((iso) => data.name(iso)).join(", ") || "Any country";
  return (
    <div className="evidence">
      <table>
        <caption className="visually-hidden">Rows used for this answer</caption>
        <thead><tr><th scope="col">{query.intent === "trend" ? "Year" : query.by ? "Country" : "Group"}</th>
          {changed && <><th scope="col" className="num">{query.start}</th><th scope="col" className="num">{query.end}</th></>}
          <th scope="col" className="num">{changed ? "Change" : answer.unit === "people" ? "People" : answer.unit}</th></tr></thead>
        <tbody>{answer.rows.map((row) => (
          <tr key={row.label}><th scope="row">{row.rank ? `${row.rank}. ` : ""}{row.label}</th>
            {changed && <><td className="num">{formatNumber(row.before ?? 0)}</td><td className="num">{formatNumber(row.after ?? 0)}</td></>}
            <td className="num">{formatNumber(row.value, answer.unit)}</td></tr>
        ))}</tbody>
      </table>
      <dl>
        <dt>Group</dt><dd>{[query.group, ...query.also].map((g) => GROUP[g].label).join(", ")}</dd>
        <dt>From</dt><dd>{names(query.origins)}</dd>
        <dt>Living in</dt><dd>{names(query.hosts)}</dd>
        <dt>Counted</dt><dd>{query.start ? `End of ${query.start} to end of ${query.end}` : `End of ${query.end}`}</dd>
        <dt>Source</dt><dd>UNHCR, downloaded {data.fetched} (version {data.version})</dd>
        <dt>Question read by</dt><dd>{readBy === "ai" ? "An AI model, which wrote the query but none of the figures" : "Fixed rules, because the AI model wasn't available"}</dd>
      </dl>
    </div>
  );
}

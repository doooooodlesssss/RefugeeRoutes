import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatNumber, runQuery } from "../shared/answer.ts";
import { Dataset, missedGroups } from "../shared/data.ts";
import { CountryNames } from "../shared/names.ts";
import { readJson } from "../shared/prompt.ts";
import { interpret, type RawQuery } from "../shared/query.ts";
import { rulesQuery } from "../shared/rules.ts";

const data = new Dataset(JSON.parse(readFileSync(new URL("../public/data/refugees.json", import.meta.url), "utf8")));
const names = new CountryNames(data);
const raw = (over: Partial<RawQuery>): RawQuery => ({ intent: "total", group: "refugees", from: [], living_in: [], rank_by: null, measure: "count", start_year: null, end_year: null, order: "most", limit: null, reason: null, ...over });
const check = (over: Partial<RawQuery>, question: string) => interpret(raw(over), question, data, names);

describe("the data", () => {
  it("holds the gap this project is about", () => {
    const pair = { origins: ["VEN"], hosts: ["COL"] };
    expect(data.total("refugees", 2025, pair)).toBe(1097);
    expect(data.total("oip", 2025, pair)).toBe(2810778);
    expect(missedGroups(data, pair, 2025)).toEqual([{ group: "oip", people: 2810778 }]);
  });
  it("gives the same total whichever side it is added up from", () => {
    for (const year of [2000, 2012, 2025]) {
      const sum = (role: "origin" | "host") => [...data.groupBy(role, "refugees", year).values()].reduce((a, b) => a + b, 0);
      expect(sum("origin")).toBe(sum("host"));
      expect(sum("host")).toBe(data.total("refugees", year));
    }
  });
  it("starts a trend when the group was first reported, not at zero", () => {
    expect(data.trend("oip")[0].year).toBe(2018);
  });
});

describe("country names", () => {
  const found = (text: string) => names.find(text).map((m) => m.isos.join("/"));
  it("prefers the longer name", () => {
    expect(found("South Sudan and Sudan")).toEqual(["SSD", "SDN"]);
    expect(found("Guinea-Bissau, Equatorial Guinea, Papua New Guinea, Guinea")).toEqual(["GNB", "GNQ", "PNG", "GIN"]);
    expect(found("Nigeria and Niger")).toEqual(["NGA", "NER"]);
  });
  it("doesn't find countries in ordinary words", () => {
    expect(found("tell us about a car")).toEqual([]);
    expect(found("the US and the CAR")).toEqual(["USA", "CAF"]);
  });
  it("ignores accents and curly quotes", () => {
    expect(found("Turkiye, Türkiye, Cote d'Ivoire, Côte d’Ivoire")).toEqual(["TUR", "TUR", "CIV", "CIV"]);
  });
  it("knows when a name is ambiguous", () => {
    expect(found("Congo")).toEqual(["COD/COG"]);
    expect(found("DR Congo")).toEqual(["COD"]);
  });
});

describe("checks on whatever wrote the query", () => {
  it("asks about an ambiguous name even if the model picked one", () => {
    expect(check({ from: ["DR Congo"] }, "How many refugees are from Congo?")).toMatchObject({ kind: "clarify", options: ["COD", "COG"] });
  });
  it("never drops the first year of a question", () => {
    expect(check({ intent: "rank", from: ["Sudan"], rank_by: "host", start_year: 2023 }, "Which countries took in the most Sudanese people since 2023?")).toMatchObject({ kind: "query", query: { measure: "change", start: 2022, end: data.to } });
  });
  it("refuses when the model names a reason but forgets the intent", () => {
    expect(check({ living_in: ["Greece"], end_year: 2015, reason: "arrivals" }, "How many people arrived in Greece in 2015?")).toMatchObject({ kind: "refuse", reason: "arrivals" });
  });
  it("refuses a forecast even if the model tried to answer it", () => {
    expect(check({ from: ["Syria"] }, "How many Syrian refugees will there be in 2030?")).toMatchObject({ kind: "refuse", reason: "forecast" });
  });
  it("rejects a query that drops or invents a country", () => {
    expect(check({ from: ["Syria"] }, "How many Syrians are in Germany?")).toMatchObject({ reason: "not_understood" });
    expect(check({ from: ["Syria"], living_in: ["Germany"] }, "How many Syrians are there?")).toMatchObject({ reason: "not_understood" });
  });
  it("rejects a query with a different year", () => {
    expect(check({ end_year: 2015 }, "How many refugees were there in 2016?")).toMatchObject({ reason: "not_understood" });
  });
  it("rejects years outside the data", () => {
    expect(check({ end_year: 1995 }, "How many refugees were there in 1995?")).toMatchObject({ reason: "year_out_of_range" });
    expect(check({ group: "oip", end_year: 2010 }, "Others in need of protection in 2010")).toMatchObject({ reason: "year_out_of_range" });
  });
  it("survives nonsense", () => {
    for (const junk of [null, "x", {}, { intent: "drop table" }, { intent: "total", group: "money" }]) {
      expect(interpret(junk as RawQuery, "How many refugees are there?", data, names).kind).toBe("refuse");
    }
  });
  it("starts 'since 2023' from the count before 2023 began", () => {
    const result = check({ intent: "rank", rank_by: "host", from: ["Sudan"], measure: "change", start_year: 2023 }, "Who took in the most Sudanese people since 2023?");
    expect(result).toMatchObject({ kind: "query", query: { start: 2022, end: data.to } });
  });
});

describe("answers", () => {
  const ask = (q: string) => {
    const result = interpret(rulesQuery(q, names, data.to), q, data, names);
    if (result.kind !== "query") throw new Error(result.kind);
    return runQuery(result.query, data);
  };
  it("only states figures that are in the rows or notes behind it", () => {
    for (const q of ["How many Syrians were living in Germany in 2016?", "Where do most Ukrainian refugees live?", "Did Uganda or Kenya host more refugees in 2020?"]) {
      const { sentence, rows, unit } = ask(q);
      const figures = (sentence.match(/\d{1,3}(,\d{3})+/g) ?? []);
      expect(figures.length).toBeGreaterThan(0);
      for (const f of figures) expect(rows.map((r) => formatNumber(r.value, unit))).toContain(f);
    }
  });
  it("puts the people a refugee count misses in the answer itself", () => {
    expect(ask("How many Palestinians are in Jordan?").sentence).toContain("2,398,179 Palestine refugees registered with UNRWA");
    const colombia = ask("How many Venezuelans are in Colombia?");
    expect(colombia.sentence).toMatch(/2,811,875 people.*2,810,778.*1,097 refugees/);
    expect(colombia.rows[0].value).toBe(colombia.rows[1].value + colombia.rows[2].value);
    expect(ask("Where do most Venezuelans live?").rows[0].iso).toBe("COL");
  });
  it("shows the whole series when a change has no first year", () => {
    expect(check({ group: "idps", living_in: ["Ukraine"], measure: "change" }, "How has internal displacement in Ukraine changed over the years?")).toMatchObject({ kind: "query", query: { intent: "trend" } });
  });
  it("keeps the country in an UNRWA question, whichever side the model put it on", () => {
    expect(check({ group: "unrwa", intent: "trend", from: ["Syria"] }, "How have UNRWA registrations in Syria changed over time?")).toMatchObject({ kind: "query", query: { hosts: ["SYR"] } });
  });
  it("ranks hosts by refugees unless the question is about people", () => {
    expect(ask("Top 10 host countries").rows[0].iso).toBe("DEU");
  });
  it("keeps to the refugee count when asked for refugees, and says what that leaves out", () => {
    const { sentence, notes } = ask("How many refugees are in Jordan?");
    expect(sentence).toContain("436,226 refugees");
    expect(notes.join(" ")).toContain("2,398,179");
  });
  it("gives one country's rate, not its total", () => {
    for (const q of ["How many refugees per person does Lebanon have?", "Lebanon refugees per person"]) {
      expect(ask(q)).toMatchObject({ unit: "per 1,000 residents", sentence: expect.stringContaining("91 refugees for every 1,000 residents") });
    }
  });
  it("names the place it was asked for", () => {
    const fourth = ask("Which country ranked 4th in total refugees in 2016?");
    expect(fourth.sentence).toContain("Iran ranked 4th");
    expect(fourth.rows[fourth.focus]).toMatchObject({ iso: "IRN", rank: 4 });
    expect(ask("second largest refugee host").sentence).toContain("ranked 2nd");
    expect(ask("Which country ranked 300th for refugees?").sentence).toContain("no 300th place");
    expect(ask("Where does Bangladesh rank for hosting refugees per person?").rows.some((r) => r.iso === "BGD")).toBe(true);
    expect(ask("Where do most refugees in Germany come from?").rows[0].iso).toBe("UKR");
  });
  it("says no to what it can't work out, instead of giving a total", () => {
    for (const q of ["How many refugees are in Taiwan?", "how many refugees are in taiwan", "How many refugees are in Africa?", "How many Tibetans are in India?",
      "What percentage of refugees come from Syria?", "Apart from Turkey, which country hosts the most refugees?", "How many refugees per capita in Jordan over time?", "How many refugees are in Kosovo per capita?"]) {
      expect(interpret(rulesQuery(q, names, data.to), q, data, names), q).toMatchObject({ kind: "refuse", detail: expect.any(String) });
      // The same goes for a model that tried to answer it anyway.
      expect(interpret(raw({}), q, data, names).kind, q).toBe("refuse");
    }
  });
  it("never calls a change arrivals without a warning", () => {
    expect(ask("Which countries took in the most Sudanese people since 2023?").notes[0]).toContain("not how many arrived");
  });
});

describe("reading a model's reply", () => {
  it("copes with fences and prose, and gives up safely", () => {
    expect(readJson('Sure!\n```json\n{"intent":"total"}\n```')).toEqual({ intent: "total" });
    expect(readJson("I can't")).toBeNull();
    expect(readJson('{"intent":')).toBeNull();
  });
});

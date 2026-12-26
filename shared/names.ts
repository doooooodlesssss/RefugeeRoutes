// Finds countries in plain English. Works out which country is meant, or says that it can't.
import type { Dataset } from "./data.ts";

// Other names for each country, in lower case without accents.
// Entries in capitals only match capitals, so "us" and "car" stay ordinary words.
const PLACES: Record<string, string> = {
  ARE: "emirates, UAE", BFA: "burkina", BIH: "bosnia", CAF: "central african rep, CAR",
  CIV: "ivory coast, cote d'ivoire",
  COD: "democratic republic of the congo, democratic republic of congo, dem rep of the congo, congo-kinshasa, congo kinshasa, DRC, DR Congo",
  COG: "republic of congo, congo-brazzaville, congo brazzaville", CPV: "cape verde", CUW: "curacao",
  CZE: "czech republic", DOM: "dominican rep", GBR: "britain, great britain, UK, U.K.", GMB: "the gambia",
  HKG: "hong kong", KOR: "republic of korea", MAC: "macao, macau", MMR: "burma", NLD: "holland", NRU: "nauru",
  PRK: "democratic people's republic of korea, DPRK", PSE: "palestine", RUS: "russian federation",
  SRB: "serbia, kosovo", SWZ: "swaziland", SYR: "syrian arab republic", TLS: "east timor", TTO: "trinidad",
  TUR: "turkey", USA: "united states of america, america, US, U.S., USA, U.S.A.", VNM: "viet nam",
};

// "Syrians in Germany" says where people are from, so these are kept apart from place names.
const PEOPLE: Record<string, string> = {
  AFG: "afghan, afghans", AGO: "angolan, angolans", ALB: "albanian, albanians",
  ARG: "argentinian, argentinians, argentine", ARM: "armenian, armenians", AUS: "australian, australians",
  AUT: "austrian, austrians", AZE: "azerbaijani, azerbaijanis", BDI: "burundian, burundians",
  BEL: "belgian, belgians", BFA: "burkinabe", BGD: "bangladeshi, bangladeshis", BGR: "bulgarian, bulgarians",
  BIH: "bosnian, bosnians", BLR: "belarusian, belarusians", BOL: "bolivian, bolivians", BRA: "brazilian, brazilians",
  BTN: "bhutanese", CAF: "central africans", CAN: "canadian, canadians", CHE: "swiss", CHL: "chilean, chileans",
  CHN: "chinese", CIV: "ivorian, ivorians", CMR: "cameroonian, cameroonians", COL: "colombian, colombians",
  CRI: "costa rican, costa ricans", CUB: "cuban, cubans", CYP: "cypriot, cypriots", CZE: "czech, czechs",
  DEU: "german, germans", DNK: "danish, danes", DZA: "algerian, algerians", ECU: "ecuadorian, ecuadorians",
  EGY: "egyptian, egyptians", ERI: "eritrean, eritreans", ESH: "sahrawi, sahrawis", ESP: "spanish, spaniards",
  EST: "estonian, estonians", ETH: "ethiopian, ethiopians", FIN: "finnish, finns", FRA: "french", GBR: "british",
  GEO: "georgian, georgians", GHA: "ghanaian, ghanaians", GIN: "guinean, guineans", GMB: "gambian, gambians",
  GRC: "greek, greeks", GTM: "guatemalan, guatemalans", HND: "honduran, hondurans",
  HRV: "croatian, croatians, croats", HTI: "haitian, haitians", HUN: "hungarian, hungarians",
  IDN: "indonesian, indonesians", IND: "indian, indians", IRL: "irish", IRN: "iranian, iranians",
  IRQ: "iraqi, iraqis", ISL: "icelandic, icelanders", ISR: "israeli, israelis", ITA: "italian, italians",
  JOR: "jordanian, jordanians", JPN: "japanese", KAZ: "kazakh, kazakhs", KEN: "kenyan, kenyans", KGZ: "kyrgyz",
  KHM: "cambodian, cambodians", KOR: "south korean, south koreans", KWT: "kuwaiti, kuwaitis",
  LAO: "lao, laotian, laotians", LBN: "lebanese", LBR: "liberian, liberians", LBY: "libyan, libyans",
  LKA: "sri lankan, sri lankans", LTU: "lithuanian, lithuanians", LVA: "latvian, latvians",
  MAR: "moroccan, moroccans", MDA: "moldovan, moldovans", MEX: "mexican, mexicans", MLI: "malian, malians",
  MMR: "burmese", MOZ: "mozambican, mozambicans", MRT: "mauritanian, mauritanians", MWI: "malawian, malawians",
  MYS: "malaysian, malaysians", NAM: "namibian, namibians", NER: "nigerien, nigeriens", NGA: "nigerian, nigerians",
  NIC: "nicaraguan, nicaraguans", NLD: "dutch", NOR: "norwegian, norwegians", NPL: "nepali, nepalis, nepalese",
  NRU: "nauruan", NZL: "new zealander, new zealanders", PAK: "pakistani, pakistanis", PAN: "panamanian, panamanians",
  PER: "peruvian, peruvians", PHL: "filipino, filipinos", POL: "polish, poles", PRK: "north korean, north koreans",
  PRT: "portuguese", PSE: "palestinian, palestinians", ROU: "romanian, romanians", RUS: "russian, russians",
  RWA: "rwandan, rwandans", SAU: "saudi, saudis", SDN: "sudanese", SEN: "senegalese",
  SGP: "singaporean, singaporeans", SLE: "sierra leonean, sierra leoneans",
  SLV: "salvadoran, salvadorans, salvadorean", SOM: "somali, somalis",
  SRB: "serbian, serbians, serbs, kosovan, kosovans", SSD: "south sudanese", SVK: "slovak, slovaks",
  SVN: "slovenian, slovenians", SWE: "swedish, swedes", SYR: "syrian, syrians", TCD: "chadian, chadians",
  TGO: "togolese", THA: "thai, thais", TJK: "tajik, tajiks", TKM: "turkmen", TUN: "tunisian, tunisians",
  TUR: "turkish, turks", TZA: "tanzanian, tanzanians", UGA: "ugandan, ugandans", UKR: "ukrainian, ukrainians",
  URY: "uruguayan, uruguayans", USA: "americans", UZB: "uzbek, uzbeks", VEN: "venezuelan, venezuelans",
  VNM: "vietnamese", YEM: "yemeni, yemenis", ZAF: "south african, south africans", ZMB: "zambian, zambians",
  ZWE: "zimbabwean, zimbabweans",
};

const AMBIGUOUS: { names: string; people: boolean; isos: string[] }[] = [
  { names: "congo, the congo", people: false, isos: ["COD", "COG"] },
  { names: "congolese", people: true, isos: ["COD", "COG"] },
  { names: "korea", people: false, isos: ["KOR", "PRK"] },
  { names: "korean, koreans", people: true, isos: ["KOR", "PRK"] },
  { names: "dominican, dominicans", people: true, isos: ["DOM", "DMA"] },
];

// Every ordinary word the questions can use. A word outside this list may be a place or a condition we'd miss.
const KNOWN = new Set(`a about abroad accept accepted accepting across added after again all already also altogether am among an and any are as asylum at away
be became because become been before being between big bigger biggest both but by came can capita change changed changes claim claimants claiming claims close come comes coming compare compared comparison could count counted countries country crisis current currently
data decline declined decrease decreased did different difference displaced displacement do does doing down drop dropped during each eight either end ended every everyone
fall fallen fell few fewer fewest fifth figure figures find first five fled flee fleeing flow follow followed for found four fourth from gain gained gave get give given go goes going gone got greater greatest grew group groups grow growing grown growth
had half happened has have having head help hi hello high higher highest his history home homes host hosted hosting hosts house housed how i idp idps if in income increase increased increases inside into international internally internal is isn't it its
just know known land large larger largest last latest least leave left less let level like list listed little live lived lives living look looking low lower lowest main major many me million more most moved much my name nation national nationalities nationality nations need needing needs new next nine no not now nowadays number numbers
of off oip on one only or order origin originate originated originating origins other others our out outside over overall
past people peoples per person persons place places please population populations position present protection provide put quantity rank ranked ranking ranks rate ratio receive received receiving recent recently record recorded records refuge refugee refugees registered registration registrations registry relative reported resident residents return returned returnees returning right rise risen rose
safe said same saw say second see seek seeker seekers seeking seen settle settled seven seventh several shelter sheltered sheltering show shown since six sixth size small smaller smallest so some source sources stateless statelessness status stay staying still take taken taking tell ten tenth than thank thanks that the their them then there these they third this those three throughout time timeline times to today together told took top total totals trend trends two
under unhcr unrwa until up us used versus vs want wanted was we wealth wealthy welcomed welcoming went were what what's whats when where where's which who who's whom whose will with within without world world's worldwide would year yearly years yet you your zero abroad ago around available biggest came eighth ninth rich poor gdp
january february march april may june july august september october november december`.split(/\s+/));

export const plain = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'");

export type Mention = { text: string; isos: string[]; people: boolean; start: number; end: number };

export class CountryNames {
  private readonly entries: { pattern: RegExp; isos: string[]; people: boolean; length: number }[] = [];
  private readonly exact = new Map<string, string[]>();

  constructor(data: Dataset) {
    const add = (name: string, isos: string[], people: boolean) => {
      const key = plain(name);
      const caps = key === key.toUpperCase();
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      this.entries.push({ pattern: new RegExp(`(?<![\\w-])${escaped}(?![\\w])`, caps ? "g" : "gi"), isos, people, length: key.length });
      this.exact.set(key.toLowerCase(), isos);
    };
    for (const c of data.countries.values()) {
      if (c.iso === "UNK" || c.iso === "XXA") continue;
      add(c.name, [c.iso], false);
      for (const name of PLACES[c.iso]?.split(", ") ?? []) add(name, [c.iso], false);
      for (const name of PEOPLE[c.iso]?.split(", ") ?? []) add(name, [c.iso], true);
    }
    for (const { names, people, isos } of AMBIGUOUS) {
      for (const name of names.split(", ")) add(name, isos, people);
    }
    this.entries.sort((a, b) => b.length - a.length);
  }

  /** Every country in the text, left to right. Longer names win, so "South Sudan" is never "Sudan". */
  find(input: string): Mention[] {
    const text = plain(input);
    const taken: Mention[] = [];
    for (const { pattern, isos, people } of this.entries) {
      for (const match of text.matchAll(pattern)) {
        const start = match.index, end = start + match[0].length;
        if (taken.some((m) => start < m.end && end > m.start)) continue;
        taken.push({ text: match[0], isos, people, start, end });
      }
    }
    return taken.sort((a, b) => a.start - b.start);
  }

  /** Words left over once countries and ordinary words are taken out. `strict` also returns lower-case ones. */
  unknown(input: string, strict: boolean): string[] {
    const text = plain(input);
    let rest = text;
    for (const m of this.find(text)) rest = rest.slice(0, m.start) + " ".repeat(m.end - m.start) + rest.slice(m.end);
    const found: string[] = [];
    for (const match of rest.matchAll(/(?<![\p{L}\d])\p{L}[\p{L}'-]*/gu)) {
      const word = match[0], bare = word.toLowerCase().replace(/'s$|'$/, "");
      if (KNOWN.has(bare) || KNOWN.has(word.toLowerCase()) || bare.split("-").every((part) => KNOWN.has(part))) continue;
      const first = !rest.slice(0, match.index).trim() && !text.slice(0, match.index).trim();
      const named = /^\p{Lu}/u.test(word) && !first;
      const placed = /\b(in|from|into|inside|within|across)\s+(the\s+)?$/i.test(rest.slice(0, match.index));
      if (strict || named || placed) found.push(word);
    }
    return found;
  }

  /** The country for a name on its own: one code, several if it is ambiguous, none if unknown. */
  resolve(name: string): string[] {
    const key = plain(name).trim().toLowerCase().replace(/^the /, "");
    const exact = this.exact.get(key) ?? this.exact.get(`the ${key}`);
    if (exact) return exact;
    const found = this.find(name);
    return found.length === 1 ? found[0].isos : [];
  }
}

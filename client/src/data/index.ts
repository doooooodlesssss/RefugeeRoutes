import raw from "./summary.json";

export type Ranked = { name: string; value: number };
export type YearSummary = {
  year: number;
  totals: {
    refugees: number;
    asylumSeekers: number;
    idps: number;
    stateless: number;
    returnedRefugees: number;
    returnedIdps: number;
  };
  hosts: Ranked[];
  origins: Ranked[];
  routes: Ranked[];
  idps: Ranked[];
  asylum: Ranked[];
};

export const summary: YearSummary[] = raw;

export const trends = summary.map(({ year, totals }) => ({ year, ...totals }));

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en");

export const formatCompact = (n: number) => compact.format(n);
export const formatFull = (n: number) => full.format(n);

export const whole = (n: number) => Math.round(n).toLocaleString("en");

/** "28.5 million", "927,000", "1,097" */
export function rounded(n: number): string {
  if (n >= 999_500) return `${(n / 1e6).toLocaleString("en", { maximumFractionDigits: 1 })} million`;
  if (n >= 10_000) return (Math.round(n / 1000) * 1000).toLocaleString("en");
  return n.toLocaleString("en");
}

export const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format;

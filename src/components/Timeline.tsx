import { useEffect, useRef, useState } from "react";
import { GROUP } from "../../shared/answer.ts";
import { compact } from "../format.ts";
import type { Layer } from "./WorldMap.tsx";

type Line = { group: Layer["group"]; tone: Layer["tone"]; points: { year: number; value: number }[] };
type Props = { lines: Line[]; from: number; to: number; year: number; onYear: (year: number) => void };

const HEIGHT = 88, EDGE = 8, STEP_MS = 650;

export function Timeline({ lines, from, to, year, onYear }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(200, entry.contentRect.width)));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  const running = playing && year < to;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => onYear(year + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [running, year, onYear]);

  const top = Math.max(1, ...lines.flatMap((l) => l.points.map((p) => p.value)));
  const x = (y: number) => EDGE + ((y - from) / (to - from)) * (width - EDGE * 2);
  const y = (v: number) => HEIGHT - 2 - (v / top) * (HEIGHT - 20);
  const play = () => { if (running) return setPlaying(false); if (year >= to) onYear(from); setPlaying(true); };

  return (
    <div className="timeline">
      <button type="button" className="btn" onClick={play}>{running ? "Pause" : "Play"}</button>
      <div className="timeline-chart" ref={box}>
        <svg width={width} height={HEIGHT} aria-hidden="true">
          <line className="base" x1={EDGE} x2={width - EDGE} y1={HEIGHT - 2} y2={HEIGHT - 2} />
          <line className="base" x1={EDGE} x2={width - EDGE} y1={y(top)} y2={y(top)} />
          <text className="axis" x={EDGE} y={y(top) - 5}>{compact(top)} people</text>
          {lines.map(({ group, tone, points }) => <polyline key={group} className={`line line-${tone}`} points={points.map((p) => `${x(p.year)},${y(p.value)}`).join(" ")} />)}
          <line className="cursor" x1={x(year)} x2={x(year)} y1={y(top)} y2={HEIGHT - 2} />
          {lines.map(({ group, tone, points }) => { const p = points.find((q) => q.year === year); return p && <circle key={group} className={`point dot-${tone}`} cx={x(year)} cy={y(p.value)} r={4} />; })}
        </svg>
        <input type="range" min={from} max={to} step={1} value={year} aria-label="Year"
          aria-valuetext={`End of ${year}. ${lines.map((l) => `${GROUP[l.group].label}: ${(l.points.find((p) => p.year === year)?.value ?? 0).toLocaleString("en")}`).join(". ")}`}
          onChange={(e) => { setPlaying(false); onYear(Number(e.target.value)); }} />
        <div className="ends" aria-hidden="true"><span>{from}</span><span>{to}</span></div>
      </div>
      <output className="year">{year}</output>
    </div>
  );
}

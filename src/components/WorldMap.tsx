import { geoEqualEarth, geoPath } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import atlas from "world-atlas/countries-110m.json";
import { GROUP } from "../../shared/answer.ts";
import type { Dataset, Measure } from "../../shared/data.ts";
import { compact, whole } from "../format.ts";

const topology = atlas as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const ANTARCTICA = "010";
const shapes = (feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>).features.filter((f) => f.id !== ANTARCTICA);
const world: FeatureCollection = { type: "FeatureCollection", features: shapes };

export type Layer = { group: Measure; tone: "seen" | "oip" | "unrwa"; values: Map<string, number> };
type Props = {
  data: Dataset;
  layers: Layer[];
  /** The largest value the circles need to show in any year, so sizes can be compared as the year changes. */
  largest: number;
  selected: string | null;
  marked: string[];
  /** A country to name with its figure, however small its circle. */
  callout: string | null;
  label: string;
  onPick: (iso: string) => void;
};

const Land = memo(function Land({ paths, selected, onPick, onHover }: { paths: { id: string; d: string; iso?: string }[]; selected: string | null; onPick: (iso: string) => void; onHover: (iso: string | null) => void }) {
  return <g>{paths.map(({ id, d, iso }) => (
    <path key={id} d={d} className={iso && iso === selected ? "land land-selected" : iso ? "land" : "land land-empty"}
      onClick={iso ? () => onPick(iso) : undefined} onPointerEnter={() => onHover(iso ?? null)} />
  ))}</g>;
});

export function WorldMap({ data, layers, largest, selected, marked, callout, label, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [hovered, setHovered] = useState<string | null>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const height = Math.round(width * 0.5);
  const { paths, places } = useMemo(() => {
    const projection = geoEqualEarth().rotate([-11, 0]).fitExtent([[4, 4], [width - 4, height - 4]], world);
    const path = geoPath(projection);
    const isoOf = new Map([...data.countries.values()].filter((c) => c.map).map((c) => [c.map, c.iso]));
    return {
      paths: shapes.map((f: Feature, i) => ({ id: `${f.id ?? "x"}-${i}`, d: path(f) ?? "", iso: isoOf.get(String(f.id)) })),
      places: new Map([...data.countries.values()].filter((c) => c.at).map((c) => [c.iso, projection(c.at!) as [number, number]])),
    };
  }, [data, width, height]);

  const biggest = Math.max(14, width * 0.045);
  const radius = (n: number) => Math.sqrt(n / Math.max(largest, 1)) * biggest;
  const circles = layers
    .flatMap(({ tone, values }) => [...values].map(([iso, value]) => ({ iso, value, tone, r: radius(value) })))
    .filter((c) => places.has(c.iso) && c.r > 0.35)
    .sort((a, b) => b.r - a.r);

  // Name the biggest few, plus anything an answer is about, as long as names don't collide.
  const totals = new Map<string, { value: number; r: number }>();
  // Added up from the data, not the circles, because the smallest circles aren't drawn on small screens.
  for (const { values } of layers) for (const [iso, value] of values) {
    if (!places.has(iso)) continue;
    const t = totals.get(iso);
    totals.set(iso, { value: (t?.value ?? 0) + value, r: Math.max(t?.r ?? 0, radius(value)) });
  }
  const wanted = [...new Set([...marked, ...(callout ? [callout] : []), ...[...totals].sort((a, b) => b[1].value - a[1].value).map(([iso]) => iso)])].slice(0, width < 560 ? 4 : 9);
  const drawn: { iso: string; text: string; x: number; y: number; w: number }[] = [];
  for (const iso of wanted) {
    const at = places.get(iso);
    if (!at) continue;
    const text = iso === callout ? `${data.name(iso)}: ${whole(totals.get(iso)?.value ?? 0)}` : data.name(iso);
    const w = text.length * 6.6 + 4;
    const spot = { iso, text, x: Math.min(Math.max(at[0], w / 2), width - w / 2), y: at[1] - (totals.get(iso)?.r ?? 2) - 5, w };
    if (spot.y > 10 && !drawn.some((d) => Math.abs(d.x - spot.x) < (d.w + w) / 2 && Math.abs(d.y - spot.y) < 14)) drawn.push(spot);
  }

  const steps = (width < 560 ? [1, 0.15] : [1, 0.25, 0.04]).map((f) => nice(largest * f)).filter((n, i, all) => n > 0 && all.indexOf(n) === i);
  const at = hovered ? places.get(hovered) : null;

  return (
    <div className="map" ref={box}>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label} onPointerLeave={() => setHovered(null)}>
        <Land paths={paths} selected={selected} onPick={onPick} onHover={setHovered} />
        <g>
          {circles.map(({ iso, tone, r }) => {
            const [x, y] = places.get(iso)!;
            return <circle key={`${iso}-${tone}`} cx={x} cy={y} r={Math.max(r, 1.2)} className={`dot dot-${tone}`} />;
          })}
          {[...totals].map(([iso, { r }]) => {
            const [x, y] = places.get(iso)!;
            return <circle key={iso} cx={x} cy={y} r={Math.max(r, 9)} className={marked.includes(iso) ? "hit hit-marked" : "hit"} onPointerEnter={() => setHovered(iso)} onClick={() => onPick(iso)} />;
          })}
          {drawn.map(({ iso, text, x, y }) => <text key={iso} x={x} y={y} className="place">{text}</text>)}
        </g>
      </svg>
      {hovered && at && (
        <div className="tip" style={{ transform: `translate(${Math.min(Math.max(at[0], 90), width - 90)}px, ${at[1]}px)` }} data-below={at[1] < 90 || undefined}>
          <div className="tip-body">
            <strong>{data.name(hovered)}</strong>
            {layers.map(({ group, tone, values }) => (
              <span key={group}><i className={`key key-${tone}`} />{GROUP[group].label}<b>{whole(values.get(hovered) ?? 0)}</b></span>
            ))}
          </div>
        </div>
      )}
      <div className="legend">
        <ul>{layers.map(({ group, tone }) => <li key={group}><i className={`key key-${tone}`} />{GROUP[group].label}</li>)}</ul>
        <svg className="sizes" width={biggest * 2 + 66} height={biggest * 2 + 4} aria-hidden="true">
          {steps.map((n) => {
            const r = radius(n), top = biggest * 2 + 2 - r * 2;
            return <g key={n}><circle cx={biggest + 1} cy={top + r} r={r} /><line x1={biggest + 1} x2={biggest * 2 + 8} y1={top} y2={top} /><text x={biggest * 2 + 12} y={top + 4}>{compact(n)}</text></g>;
          })}
        </svg>
      </div>
    </div>
  );
}

function nice(n: number): number {
  if (n < 1) return 0;
  const power = 10 ** Math.floor(Math.log10(n));
  return ([5, 2, 1].find((m) => m * power <= n) ?? 1) * power;
}

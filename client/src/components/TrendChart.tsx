import { useTheme } from "@mui/material";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import BoxHeader from "./BoxHeader";
import DashboardBox from "./DashboardBox";
import { formatCompact, formatFull, trends } from "@/data";

type Series = { key: keyof (typeof trends)[number]; label: string; color: string };
type Props = { gridArea: string; title: string; subtitle: string; series: Series[] };

const TrendChart = ({ gridArea, title, subtitle, series }: Props) => {
  const { palette } = useTheme();
  return (
    <DashboardBox gridArea={gridArea} height="500px" minWidth={0}>
      <BoxHeader title={title} subtitle={subtitle} sideText="2000–2024" />
      <ResponsiveContainer width="100%" height="85%">
        <LineChart data={trends} margin={{ top: 20, right: 32, left: 8, bottom: 8 }}>
          <CartesianGrid vertical={false} stroke={palette.grey[800]} />
          <XAxis dataKey="year" tick={{ fill: palette.grey[500] }} tickLine={false} style={{ fontSize: "10px" }} />
          <YAxis tickFormatter={formatCompact} tick={{ fill: palette.grey[500] }} tickLine={false} axisLine={false} style={{ fontSize: "10px" }} />
          <Tooltip formatter={(value: number) => formatFull(value)} labelStyle={{ color: "#1f2026" }} contentStyle={{ backgroundColor: palette.grey[100] }} />
          <Legend />
          {series.map(({ key, label, color }) => (
            <Line key={key} dataKey={key} name={label} stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </DashboardBox>
  );
};

export default TrendChart;

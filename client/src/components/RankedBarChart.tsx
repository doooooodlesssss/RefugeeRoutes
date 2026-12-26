import { useTheme } from "@mui/material";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import BoxHeader from "./BoxHeader";
import DashboardBox from "./DashboardBox";
import { formatCompact, formatFull, type Ranked } from "@/data";

type Props = {
  gridArea: string;
  title: string;
  subtitle: string;
  sideText: string;
  data: Ranked[];
  color: string;
  labelWidth?: number;
};

const shorten = (name: string, max: number) =>
  name.length > max ? `${name.slice(0, max - 1)}…` : name;

const RankedBarChart = ({ gridArea, title, subtitle, sideText, data, color, labelWidth = 120 }: Props) => {
  const { palette } = useTheme();
  return (
    <DashboardBox gridArea={gridArea} height="380px" minWidth={0}>
      <BoxHeader title={title} subtitle={subtitle} sideText={sideText} />
      <ResponsiveContainer width="100%" height="83%">
        <BarChart data={data} layout="vertical" margin={{ top: 12, right: 24, left: 8, bottom: 8 }}>
          <CartesianGrid horizontal={false} stroke={palette.grey[800]} />
          <XAxis type="number" tickFormatter={formatCompact} tick={{ fill: palette.grey[500] }} tickLine={false} axisLine={false} style={{ fontSize: "10px" }} />
          <YAxis
            type="category"
            dataKey="name"
            width={labelWidth}
            interval={0}
            tickLine={false}
            axisLine={false}
            tick={{ fill: palette.grey[400], width: labelWidth * 2 }}
            tickFormatter={(name: string) => shorten(name, Math.floor(labelWidth / 5.5))}
            style={{ fontSize: "10px" }}
          />
          <Tooltip
            cursor={{ fill: palette.grey[900] }}
            formatter={(value: number) => [formatFull(value), "People"]}
            labelStyle={{ color: palette.grey[900] }}
            itemStyle={{ color: palette.grey[900] }}
          />
          <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </DashboardBox>
  );
};

export default RankedBarChart;

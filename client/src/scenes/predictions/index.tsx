import { Box, useTheme } from "@mui/material";
import TrendChart from "@/components/TrendChart";

const Predictions = () => {
  const { palette } = useTheme();

  return (
    <Box
      width="100%"
      display="grid"
      gap="1.5rem"
      sx={{ gridTemplateColumns: "minmax(0, 1fr)", gridTemplateAreas: `"chart1" "chart2"` }}
    >
      <TrendChart
        gridArea="chart1"
        title="People displaced over time"
        subtitle="Worldwide totals by year"
        series={[
          { key: "idps", label: "Internally displaced", color: palette.secondary[500] },
          { key: "refugees", label: "Refugees", color: palette.primary[500] },
          { key: "asylumSeekers", label: "Asylum seekers", color: palette.tertiary[500] },
        ]}
      />
      <TrendChart
        gridArea="chart2"
        title="People returning home"
        subtitle="Returns recorded each year"
        series={[
          { key: "returnedIdps", label: "Returned internally displaced", color: palette.secondary[500] },
          { key: "returnedRefugees", label: "Returned refugees", color: palette.primary[500] },
        ]}
      />
    </Box>
  );
};

export default Predictions;

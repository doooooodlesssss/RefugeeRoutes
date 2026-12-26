import { useTheme } from "@mui/material";
import RankedBarChart from "@/components/RankedBarChart";
import { useYearFilter } from "@/components/YearFilterContext";
import { formatCompact, summary } from "@/data";

const Charts = () => {
  const { palette } = useTheme();
  const { selectedYear } = useYearFilter();
  const data = summary.find((s) => s.year === selectedYear) ?? summary[summary.length - 1];
  const { totals } = data;
  const refugees = `${formatCompact(totals.refugees)} refugees`;

  return (
    <>
      <RankedBarChart
        gridArea="a"
        title="Where refugees live"
        subtitle="Countries hosting the most refugees"
        sideText={refugees}
        data={data.hosts}
        color={palette.primary[500]}
      />
      <RankedBarChart
        gridArea="b"
        title="Where refugees come from"
        subtitle="Countries of origin with the most refugees"
        sideText={refugees}
        data={data.origins}
        color={palette.secondary[500]}
      />
      <RankedBarChart
        gridArea="c"
        title="Largest refugee routes"
        subtitle="Country of origin → country of asylum"
        sideText={refugees}
        data={data.routes}
        color={palette.tertiary[500]}
        labelWidth={170}
      />
      <RankedBarChart
        gridArea="g"
        title="Displaced and stateless people"
        subtitle="Worldwide total for each group"
        sideText={String(data.year)}
        data={[
          { name: "Internally displaced", value: totals.idps },
          { name: "Refugees", value: totals.refugees },
          { name: "Asylum seekers", value: totals.asylumSeekers },
          { name: "Stateless", value: totals.stateless },
        ]}
        color={palette.primary[500]}
      />
      <RankedBarChart
        gridArea="h"
        title="Displaced inside their own country"
        subtitle="Countries with the most internally displaced people"
        sideText={`${formatCompact(totals.idps)} people`}
        data={data.idps}
        color={palette.secondary[500]}
      />
      <RankedBarChart
        gridArea="i"
        title="Asylum seekers"
        subtitle="Countries with the most asylum seekers"
        sideText={`${formatCompact(totals.asylumSeekers)} people`}
        data={data.asylum}
        color={palette.tertiary[500]}
      />
    </>
  );
};

export default Charts;

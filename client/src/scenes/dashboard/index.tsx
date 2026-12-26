import { Box, useMediaQuery } from "@mui/material";
import Charts from "./Charts";
import YearSelector from "@/components/YearSelector";
import { YearFilterProvider } from "@/components/YearFilterContext";

const gridTemplateLargeScreens = `
  "year year year"
  "a b c"
  "g h i"
`;

const gridTemplateSmallScreens = `"year" "a" "b" "c" "g" "h" "i"`;

const Dashboard = () => {
  const isAboveMediumScreens = useMediaQuery("(min-width: 1200px)");

  return (
    <YearFilterProvider>
      <Box
        width="100%"
        display="grid"
        gap="1.5rem"
        sx={{
          gridTemplateColumns: isAboveMediumScreens ? "repeat(3, minmax(0, 1fr))" : "minmax(0, 1fr)",
          gridTemplateAreas: isAboveMediumScreens ? gridTemplateLargeScreens : gridTemplateSmallScreens,
        }}
      >
        <Box gridArea="year" minWidth={0}>
          <YearSelector />
        </Box>
        <Charts />
      </Box>
    </YearFilterProvider>
  );
};

export default Dashboard;

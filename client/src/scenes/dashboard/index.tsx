import { Box, useMediaQuery } from "@mui/material";
import Row1 from "./Row1";
import Row2 from "./Row2";
import Row3 from "./Row3";
import YearSelector from "@/components/YearSelector";
import { YearFilterProvider } from "@/components/YearFilterContext";

const gridTemplateLargeScreens = `
  "year year year"
  "a b c"
  "a b c"
  "a b c"
  "a b c"
  "a b c"
  "a b c"
  "g h i"
  "g h i"
  "g h i"
  "g h i"
  "g h i"
  "g h i"
  "g h i"
  "g h i"
`;

const gridTemplateSmallScreens = `
  "year"
  "a"
  "a"
  "a"
  "a"
  "b"
  "b"
  "b"
  "b"
  "c"
  "c"
  "c"
  "d"
  "d"
  "d"
  "e"
  "e"
  "f"
  "f"
  "f"
  "g"
  "g"
  "g"
  "h"
  "h"
  "h"
  "h"
  "i"
  "i"
  "j"
  "j"
`;

const Dashboard = () => {
  const isAboveMediumScreens = useMediaQuery("(min-width: 1200px)");

  return (
    <YearFilterProvider>
      <Box
        width="103%"
        minHeight="100vh"
        display="grid"
        gap="1.5rem"
        sx={
          isAboveMediumScreens
            ? {
                gridTemplateColumns: "1fr 1fr 1fr",
                gridTemplateAreas: gridTemplateLargeScreens,
                gridAutoRows: "auto", 
              }
            : {
                gridTemplateAreas: gridTemplateSmallScreens,
                gridAutoRows: "auto",
                gridAutoColumns: "1fr",
              }
        }
      >
        <Box gridArea="year" sx={{ display: 'flex', justifyContent: 'center' }}>
          <YearSelector />
        </Box>

        <Row1 />
        <Row2 />
        <Row3 />
      </Box>
    </YearFilterProvider>
  );
};

export default Dashboard;



import { Box, useMediaQuery } from "@mui/material";
import MongoChart from "@/components/MongoChart"; 
import { YearFilterProvider } from "@/components/YearFilterContext";

const gridTemplateLargeScreens = `
  "chart1"
  "chart2"
`;

const gridTemplateSmallScreens = `
  "chart1"
  "chart2"
`;

const Predictions = () => {
  const isAboveMediumScreens = useMediaQuery("(min-width: 1200px)");

  return (
    <YearFilterProvider>
      <Box
        width="100%"
        minHeight="100vh"
        display="grid"
        gap="1.5rem"
        sx={
          isAboveMediumScreens
            ? {
                gridTemplateColumns: "1fr",
                gridTemplateAreas: gridTemplateLargeScreens,
                gridAutoRows: "auto",
              }
            : {
                gridTemplateColumns: "1fr",
                gridTemplateAreas: gridTemplateSmallScreens,
                gridAutoRows: "auto",
              }
        }
      >
        <Box gridArea="chart1" height="500px" width="100%">
          <MongoChart
            baseUrl="https://charts.mongodb.com/charts-mig-fjtcovc"
            chartId="0c8f589b-3de8-4c65-af8a-91131a3b5ca4"
            height="100%"
            width="100%"
          />
        </Box>

        <Box gridArea="chart2" height="500px" width="100%">
          <MongoChart
            baseUrl="https://charts.mongodb.com/charts-mig-fjtcovc"
            chartId="143e2b38-fb87-4a52-864b-fe3cdb51fd9b"
            height="100%"
            width="100%"
          />
        </Box>
      </Box>
    </YearFilterProvider>
  );
};

export default Predictions;

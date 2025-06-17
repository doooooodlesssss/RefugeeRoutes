import BoxHeader from "@/components/BoxHeader";
import DashboardBox from "@/components/DashboardBox";
import MongoChart from "@/components/MongoChart";

const Row2 = () => {
  return (
    <>
    <DashboardBox gridArea="d">
        
        <MongoChart 
          chartId="0c8f589b-3de8-4c65-af8a-91131a3b5ca4" 
          baseUrl="https://charts.mongodb.com/charts-mig-fjtcovc"
        />
      </DashboardBox>
      
      {/* <DashboardBox gridArea="e">
        
        <MongoChart 
          chartId="a06273f6-2dd5-462e-b6fb-9bfdf4ae5bf9" 
          baseUrl="https://charts.mongodb.com/charts-mig-fjtcovc"
        />
      </DashboardBox> */}
      
      <DashboardBox gridArea="f">
        
        <MongoChart 
          chartId="143e2b38-fb87-4a52-864b-fe3cdb51fd9b" 
          baseUrl="https://charts.mongodb.com/charts-mig-fjtcovc"
        />
      </DashboardBox>
      
    </>
  );
};

export default Row2;


// import BoxHeader from "@/components/BoxHeader";
// import DashboardBox from "@/components/DashboardBox";
// import FlexBetween from "@/components/FlexBetween";
// import { useGetKpisQuery, useGetProductsQuery } from "@/state/api";
// import { Box, Typography, useTheme } from "@mui/material";
// import React, { useMemo } from "react";
// import {
//   Tooltip,
//   CartesianGrid,
//   LineChart,
//   ResponsiveContainer,
//   XAxis,
//   YAxis,
//   Line,
//   PieChart,
//   Pie,
//   Cell,
//   ScatterChart,
//   Scatter,
//   ZAxis,
// } from "recharts";

// const pieData = [
//   { name: "Group A", value: 600 },
//   { name: "Group B", value: 400 },
// ];

// const Row2 = () => {
//   const { palette } = useTheme();
//   const pieColors = [palette.primary[800], palette.primary[300]];
//   const { data: operationalData } = useGetKpisQuery();
//   const { data: productData } = useGetProductsQuery();

//   const operationalExpenses = useMemo(() => {
//     return (
//       operationalData &&
//       operationalData[0].monthlyData.map(
//         ({ month, operationalExpenses, nonOperationalExpenses }) => {
//           return {
//             name: month.substring(0, 3),
//             "Operational Expenses": operationalExpenses,
//             "Non Operational Expenses": nonOperationalExpenses,
//           };
//         }
//       )
//     );
//   }, [operationalData]);

//   const productExpenseData = useMemo(() => {
//     return (
//       productData &&
//       productData.map(({ _id, price, expense }) => {
//         return {
//           id: _id,
//           price: price,
//           expense: expense,
//         };
//       })
//     );
//   }, [productData]);

//   return (
//     <>
//       <DashboardBox gridArea="d">
//         <BoxHeader
//           title="Operational vs Non-Operational Expenses"
//           sideText="+4%"
//         />
//         <ResponsiveContainer width="100%" height="100%">
//           <LineChart
//             data={operationalExpenses}
//             margin={{
//               top: 20,
//               right: 0,
//               left: -10,
//               bottom: 55,
//             }}
//           >
//             <CartesianGrid vertical={false} stroke={palette.grey[800]} />
//             <XAxis
//               dataKey="name"
//               tickLine={false}
//               style={{ fontSize: "10px" }}
//             />
//             <YAxis
//               yAxisId="left"
//               orientation="left"
//               tickLine={false}
//               axisLine={false}
//               style={{ fontSize: "10px" }}
//             />
//             <YAxis
//               yAxisId="right"
//               orientation="right"
//               tickLine={false}
//               axisLine={false}
//               style={{ fontSize: "10px" }}
//             />
//             <Tooltip />
//             <Line
//               yAxisId="left"
//               type="monotone"
//               dataKey="Non Operational Expenses"
//               stroke={palette.tertiary[500]}
//             />
//             <Line
//               yAxisId="right"
//               type="monotone"
//               dataKey="Operational Expenses"
//               stroke={palette.primary.main}
//             />
//           </LineChart>
//         </ResponsiveContainer>
//       </DashboardBox> <DashboardBox gridArea="f">
//         <BoxHeader
//           title="Operational vs Non-Operational Expenses"
//           sideText="+4%"
//         />
//         <ResponsiveContainer width="100%" height="100%">
//           <LineChart
//             data={operationalExpenses}
//             margin={{
//               top: 20,
//               right: 0,
//               left: -10,
//               bottom: 55,
//             }}
//           >
//             <CartesianGrid vertical={false} stroke={palette.grey[800]} />
//             <XAxis
//               dataKey="name"
//               tickLine={false}
//               style={{ fontSize: "10px" }}
//             />
//             <YAxis
//               yAxisId="left"
//               orientation="left"
//               tickLine={false}
//               axisLine={false}
//               style={{ fontSize: "10px" }}
//             />
//             <YAxis
//               yAxisId="right"
//               orientation="right"
//               tickLine={false}
//               axisLine={false}
//               style={{ fontSize: "10px" }}
//             />
//             <Tooltip />
//             <Line
//               yAxisId="left"
//               type="monotone"
//               dataKey="Non Operational Expenses"
//               stroke={palette.tertiary[500]}
//             />
//             <Line
//               yAxisId="right"
//               type="monotone"
//               dataKey="Operational Expenses"
//               stroke={palette.primary.main}
//             />
//           </LineChart>
//         </ResponsiveContainer>
//       </DashboardBox>
      
//     </>
//   );
// };

// export default Row2;
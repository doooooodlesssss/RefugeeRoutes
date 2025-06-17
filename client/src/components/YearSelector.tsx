import { Button, ButtonGroup, Box, Typography } from '@mui/material';
import { useYearFilter } from './YearFilterContext';

const YearSelector = () => {
  const { selectedYear, setSelectedYear } = useYearFilter();
  const startYear = 2000;
  const endYear = 2024;
  const years = Array.from({ length: endYear - startYear + 1 }, (_, i) => startYear + i);

  return (
    <Box display="flex" flexDirection="column" alignItems="center" mb={2}>
      <Typography 
        variant="subtitle1" 
        gutterBottom 
        sx={{ color: 'primary.main' }} 
      >
        Selected Year: {selectedYear}
      </Typography>

      <Box width="100%" overflow="auto">
        <ButtonGroup variant="outlined" size="small">
          {years.map(year => (
            <Button
              key={year}
              onClick={() => setSelectedYear(year)}
              variant={year === selectedYear ? 'contained' : 'outlined'}
              sx={{ minWidth: '60px' }}
            >
              {year}
            </Button>
          ))}
        </ButtonGroup>
      </Box>
    </Box>
  );
};

export default YearSelector;
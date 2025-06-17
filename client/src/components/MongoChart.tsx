import React, { useEffect, useRef, useState } from 'react';
import { useYearFilter } from './YearFilterContext';

interface MongoChartProps {
  chartId: string;
  baseUrl: string;
  height?: string;
  width?: string;
}

const MongoChart: React.FC<MongoChartProps> = ({
  chartId,
  baseUrl,
  height = '100%',
  width = '100%',
}) => {
  const { selectedYear } = useYearFilter();
  const chartRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    let chart: any;

    const loadChart = async () => {
      try {
        const { default: ChartsEmbedSDK } = await import('@mongodb-js/charts-embed-dom');
        const sdk = new ChartsEmbedSDK({ baseUrl }); 
        
        chart = sdk.createChart({
          chartId,
          theme: 'dark',
          background: 'transparent',
        });

        if (mounted && chartRef.current) {
          await chart.render(chartRef.current);
          await chart.setFilter({ year: selectedYear });
          setError(null);
        }
      } catch (err: unknown) {
        if (mounted) {
          console.error('Chart loading failed:', err);
          setError('Failed to load chart. Please try again later.');
        }
      }
    };

    loadChart();

    return () => {
      mounted = false;
    };
  }, [baseUrl, chartId, height, width, selectedYear]);

  return (
    <div style={{ height, width }}>
      {error ? (
        <div
          style={{
            color: 'red',
            padding: '1rem',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {error}
        </div>
      ) : (
        <div ref={chartRef} style={{ height: '100%', width: '100%' }} />
      )}
    </div>
  );
};
export default MongoChart;
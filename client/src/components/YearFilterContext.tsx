import { createContext, useContext, useState } from 'react';

interface YearFilterContextType {
  selectedYear: number;
  setSelectedYear: (year: number) => void;
}

const YearFilterContext = createContext<YearFilterContextType | undefined>(undefined);

// Latest year in the dataset (2000-2024)
const LATEST_YEAR = 2024;

export const YearFilterProvider: React.FC<{children: React.ReactNode}> = ({ children }) => {
  const [selectedYear, setSelectedYear] = useState<number>(LATEST_YEAR);
  
  return (
    <YearFilterContext.Provider value={{ selectedYear, setSelectedYear }}>
      {children}
    </YearFilterContext.Provider>
  );
};

export const useYearFilter = () => {
  const context = useContext(YearFilterContext);
  if (!context) {
    throw new Error('useYearFilter must be used within a YearFilterProvider');
  }
  return context;
};
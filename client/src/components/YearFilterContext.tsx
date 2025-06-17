import { createContext, useContext, useState } from 'react';

interface YearFilterContextType {
  selectedYear: number;
  setSelectedYear: (year: number) => void;
}

const YearFilterContext = createContext<YearFilterContextType | undefined>(undefined);

export const YearFilterProvider: React.FC<{children: React.ReactNode}> = ({ children }) => {
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  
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
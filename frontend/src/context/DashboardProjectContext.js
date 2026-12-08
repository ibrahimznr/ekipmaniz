import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { seciliProjeOku, seciliProjeYaz, OLAY } from '@/utils/seciliProje';

const DashboardProjectContext = createContext({ projectId: 'all', setProjectId: () => {} });

// Seçim, mobil üst çubuktaki proje seçici ile ortaktır (utils/seciliProje.js).
export const DashboardProjectProvider = ({ children }) => {
  const [projectId, setProjectIdState] = useState(() => seciliProjeOku().id);

  useEffect(() => {
    const dinle = (e) => setProjectIdState(e.detail?.id || 'all');
    window.addEventListener(OLAY, dinle);
    return () => window.removeEventListener(OLAY, dinle);
  }, []);

  const setProjectId = useCallback((id, ad) => {
    setProjectIdState(id || 'all');
    seciliProjeYaz(id, ad);
  }, []);

  return (
    <DashboardProjectContext.Provider value={{ projectId, setProjectId }}>
      {children}
    </DashboardProjectContext.Provider>
  );
};

export const useDashboardProject = () => useContext(DashboardProjectContext);

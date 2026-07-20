import React, { createContext, useContext, useState } from 'react';

const DashboardProjectContext = createContext({ projectId: 'all', setProjectId: () => {} });

export const DashboardProjectProvider = ({ children }) => {
  const [projectId, setProjectId] = useState('all');
  return (
    <DashboardProjectContext.Provider value={{ projectId, setProjectId }}>
      {children}
    </DashboardProjectContext.Provider>
  );
};

export const useDashboardProject = () => useContext(DashboardProjectContext);

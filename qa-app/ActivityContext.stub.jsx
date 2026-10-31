import React from 'react';

/** QA stub: the bell feed is not under test. */
export const ActivityContext = React.createContext(null);
export const useActivity = () => ({ record: async () => {} });

export const ActivityProvider = ({ children }) => children;

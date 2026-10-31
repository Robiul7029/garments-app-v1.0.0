import React from 'react';

/** QA stub: every screen is signed in as one device account. */
export const AuthContext = React.createContext({ user: { username: 'QA Device', email: 'qa@example.com' } });
export const useAuth = () => ({
  user: { username: 'QA Device', email: 'qa@example.com', role: 'admin', isSuperAdmin: true },
  loading: false,
  authHint: 'signin',
});

export const AuthProvider = ({ children }) => children;

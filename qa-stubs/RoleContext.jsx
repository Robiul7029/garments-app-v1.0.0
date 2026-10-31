/** QA STUB — an always-admin role, so the Smart Attendance form renders. */
import React from 'react';

export function RoleProvider({ children }) { return children; }
export function useRole() { return { role: 'admin', isAdmin: true, canEdit: true }; }

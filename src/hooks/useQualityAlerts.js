import { useMemo } from 'react';
import { useErpData } from '../context/ErpDataContext';
import { usePermissions } from '../context/PermissionContext';
import { C } from '../config/erpSchema';
import { MODULE } from '../config/erpRoles';
import { resolveQualitySettings, QUALITY_SETTINGS_ID } from '../config/qualitySettings';
import {
  evaluateQualityAlerts, flattenInspections, normaliseInspection, reworkFigures,
} from '../config/qualityEngine';

/**
 * The quality alerts, for the header's notification bell.
 *
 * The Quality Control screen used to carry an "Alerts" tab. The alerts are a
 * NOTIFICATION, so they belong with the other notifications in the bell — this
 * hook is what feeds them there. It evaluates the SAME rules
 * (`evaluateQualityAlerts`) over the SAME live collections the screen reads, so
 * the bell and the screen can never disagree.
 *
 * Returns `[]` for a role that may not see quality alerts, and for an account
 * that cannot read the quality module at all — the bell then simply shows the
 * activity notifications it always did.
 */
export function useQualityAlerts() {
  const erp = useErpData();
  const permissions = usePermissions();

  const allowed = useMemo(() => {
    try {
      return typeof permissions?.can === 'function' ? Boolean(permissions.can(MODULE.QUALITY)) : false;
    } catch {
      return false;
    }
  }, [permissions]);

  const inlineRows = erp.rows('inlineQc') || [];
  const endlineRows = erp.rows('endLineQc') || [];
  const finalRows = erp.rows('finalInspections') || [];
  const reworkRows = erp.rows('reworkJobs') || [];
  const settingsDoc = erp.rows('qualitySettings') || [];

  return useMemo(() => {
    if (!allowed) return [];
    const settings = resolveQualitySettings(
      settingsDoc.find((s) => s.id === QUALITY_SETTINGS_ID) || settingsDoc[0],
    );
    const rows = flattenInspections({ inline: inlineRows, endline: endlineRows, final: finalRows });
    const rework = reworkRows.map((job) => ({ ...job, ...reworkFigures(job) }));
    return evaluateQualityAlerts({ rows, rework, thresholds: settings });
  }, [allowed, inlineRows, endlineRows, finalRows, reworkRows, settingsDoc]);
}

export default useQualityAlerts;

/**
 * ROBIUL GARMENTS ERP — Quality Settings, as stored and as read.
 *
 * The Quality Management module's configuration is ONE document in
 * `qualitySettings`: the alert thresholds plus the default AQL plan. It lives
 * on its own rather than inside a component's state so the dashboard, the
 * alert engine and the Settings tab all judge by the same numbers — and so a
 * factory can tune them without a deployment.
 */
import { DEFAULT_QUALITY_THRESHOLDS } from './qualityEngine';
import { toNumber } from '../utils/erpCalculations';

/** The one document id the settings are stored under. */
export const QUALITY_SETTINGS_ID = 'quality';

/** The default values every field falls back to. */
export const QUALITY_SETTINGS_DEFAULTS = {
  name: 'Default',
  ...DEFAULT_QUALITY_THRESHOLDS,
  defaultAql: '2.5',
  defaultInspectionLevel: 'II',
};

/**
 * The settings a screen should actually use: the stored values, each validated,
 * falling back to the default. A blank or corrupted field never becomes a NaN
 * threshold that silences every alert.
 */
export function resolveQualitySettings(stored) {
  const src = stored && typeof stored === 'object' ? stored : {};
  const num = (key, min = 0) => {
    const value = toNumber(src[key], NaN);
    return Number.isFinite(value) && value >= min ? value : QUALITY_SETTINGS_DEFAULTS[key];
  };
  return {
    name: String(src.name || QUALITY_SETTINGS_DEFAULTS.name),
    defectRateLimit: num('defectRateLimit'),
    dhuLimit: num('dhuLimit'),
    fpyFloor: num('fpyFloor'),
    reworkOverdueDays: num('reworkOverdueDays'),
    repeatedDefectCount: num('repeatedDefectCount', 1),
    criticalDefectLimit: num('criticalDefectLimit', 1),
    defaultAql: /^(0\.65|1\.0|1\.5|2\.5|4\.0|6\.5)$/.test(String(src.defaultAql))
      ? String(src.defaultAql)
      : QUALITY_SETTINGS_DEFAULTS.defaultAql,
    defaultInspectionLevel: ['I', 'II', 'III'].includes(String(src.defaultInspectionLevel))
      ? String(src.defaultInspectionLevel)
      : QUALITY_SETTINGS_DEFAULTS.defaultInspectionLevel,
  };
}

/** The document body to save. */
export function toQualitySettingsDoc(values = {}) {
  const resolved = resolveQualitySettings(values);
  return { ...resolved };
}

import React from 'react';
import { useData } from '../context/DataContext';

/**
 * ============================================================
 * CLOUD SYNC STRIP — the one place that says where the data lives.
 *
 * Every row the app saves goes to Firestore and is shared with every other device. While
 * that is true, this renders nothing: a working connection is not news.
 *
 * It appears only when it has something to say:
 *
 *   • still connecting — the first Firestore snapshot has not arrived, so the screen is
 *     showing this device's cached copy
 *   • a problem — a write was refused, or the connection dropped; the message from
 *     DataContext says which, and whether the last entry reached the cloud
 *
 * Rendered once, above the routing, so every screen gets the same honest status instead
 * of each one inventing its own ("Offline", "Saved locally", …).
 * ============================================================
 */
export default function SyncStatusBar() {
  const { cloudError, cloudReady } = useData() || {};

  // No provider, or the cloud is answering normally: nothing to report.
  if (!cloudError && cloudReady) return null;

  const tone = cloudError ? 'warning' : 'info';
  const message = cloudError
    || 'Connecting to the cloud — showing the records saved on this device until it answers.';

  return (
    <div className={`sync-status sync-status-${tone}`} role="status" aria-live="polite">
      <span className="sync-status-dot" aria-hidden="true" />
      <span className="sync-status-text">{message}</span>
    </div>
  );
}

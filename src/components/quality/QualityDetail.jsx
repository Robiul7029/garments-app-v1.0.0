import React from 'react';
import { Modal, StatusPill, Rate, goodLowTone, goodHighTone, EmptyState } from './QualityPrimitives';
import { typeLabel, formatTime } from './QualityTable';
import { photoSrc, photoFullSrc } from '../../services/defectPhotos';
import { defectCategoryOf, reworkFigures, reworkStatusOf } from '../../config/qualityEngine';

/**
 * ART BUTIQUE GARMENTS ERP — one inspection, in full.
 *
 * The drawer a row's eye icon opens: every figure the check recorded, the
 * defect rows behind the rates, the photos, the AQL verdict and the rework jobs
 * raised against it. It is deliberately read-only — editing goes through the
 * form, so a number can never be changed without the validation running.
 */
export function InspectionDetail({ row, library = [], rework = [], onClose, onEdit, canEdit, onCreateRework }) {
  if (!row) return null;
  const status = {
    label: row.statusLabel || (row.result || 'Passed'),
    tone: row.statusTone || 'success',
  };
  const photos = row.raw?.photos || [];
  const isFinal = row.type === 'final';

  return (
    <Modal
      open={Boolean(row)}
      wide
      title={`Inspection ${row.id ? String(row.id).slice(-10) : ''}`}
      subtitle={`${typeLabel(row.type)} · ${row.date || 'undated'}${row.time ? ` ${formatTime(row.time)}` : ''} · ${row.line || 'no line'}`}
      onClose={onClose}
      footer={(
        <>
          {onCreateRework && <button type="button" className="qm-btn qm-btn-outline" onClick={onCreateRework}>🛠 Raise rework</button>}
          {onEdit && canEdit && <button type="button" className="qm-btn qm-btn-primary" onClick={onEdit}>✏️ Edit inspection</button>}
          <button type="button" className="qm-btn qm-btn-ghost" onClick={onClose}>Close</button>
        </>
      )}
    >
      <div className="qm-detail-head">
        <StatusPill label={status.label} tone={status.tone} dot />
        <span className="qm-type-chip">{typeLabel(row.type)}</span>
        {row.raw?.status && <span className="qm-sub-tag">Verification: {row.raw.status}</span>}
      </div>

      <div className="qm-detail-grid">
        <Detail label="Buyer" value={row.buyer} />
        <Detail label="Style" value={row.style} />
        <Detail label="Order No" value={row.orderNo} mono />
        <Detail label="PO Number" value={row.poNo} mono />
        <Detail label="PO Qty" value={row.poQty} />
        <Detail label="Model Number" value={row.modelNo} />
        <Detail label="Model Name" value={row.modelName} />
        <Detail label="Work Type / Product Description" value={row.workType} />
        <Detail label="Pants Type / Product Category" value={row.productType} />
        <Detail label="Production Line" value={row.line} />
        <Detail label="Department" value={row.department} />
        <Detail label="Operation" value={row.operation} />
        <Detail label="QC Inspector" value={row.inspector} />
        <Detail label="Operator ID" value={row.raw?.operatorId} />
        <Detail label="Shift" value={row.shift} />
        {/* WHICH INSPECTION POINT — the same three names the Daily Production QC
            form offers, so a check reads the same on both screens. */}
        <Detail label="Check Type" value={row.raw?.checkType || row.raw?.check_type} />
        <Detail label="Color / Size" value={[row.color, row.size].filter(Boolean).join(' · ')} />
        <Detail label={isFinal ? 'PO Qty' : 'Line Output'} value={isFinal ? row.poQty : row.raw?.totalOutput} />
        {isFinal && <Detail label="AQL / Level" value={`${row.raw?.aql || '—'} · Level ${row.raw?.inspectionLevel || '—'}`} />}
        {isFinal && <Detail label="Sample Size" value={row.checked} />}
        {isFinal && <Detail label="Accept / Reject" value={`${row.raw?.acceptNumber ?? '—'} / ${row.raw?.rejectNumber ?? '—'}`} />}
      </div>

      <div className="qm-live-readout">
        <div><span>Checked</span><strong>{(row.checked || 0).toLocaleString()}</strong></div>
        <div><span>Passed</span><strong>{(row.passed || 0).toLocaleString()}</strong></div>
        <div><span>Defective</span><strong>{(row.defective || 0).toLocaleString()}</strong></div>
        <div><span>Defect Rate</span><Rate value={row.metrics?.defectRate ?? 0} tone={goodLowTone(row.metrics?.defectRate)} /></div>
        <div><span>DHU</span><strong>{row.metrics?.dhu ?? 0}</strong></div>
        <div><span>First Pass Yield</span><Rate value={row.metrics?.fpy ?? 0} tone={goodHighTone(row.metrics?.fpy)} /></div>
        <div><span>Rework / Reject</span><strong>{(row.rework || 0).toLocaleString()} / {(row.rejected || 0).toLocaleString()}</strong></div>
        {isFinal && <div><span>Critical Defects</span><strong className={row.criticalDefects ? 'qm-danger-text' : ''}>{row.criticalDefects || 0}</strong></div>}
      </div>

      {isFinal && row.raw?.aqlReason && (
        <p className={`qm-aql-verdict qm-tone-${String(row.result).toLowerCase().startsWith('fail') ? 'danger' : 'good'}`}>
          {row.raw.aqlReason}
        </p>
      )}

      {(row.defects || []).length > 0 && (
        <section className="qm-detail-section">
          <h4>Defects found</h4>
          <div className="qm-table-scroll">
            <table className="qm-mini-table">
              <thead><tr><th>Defect</th><th>Category</th><th>Severity</th><th className="right">Qty</th><th>Note</th></tr></thead>
              <tbody>
                {row.defects.map((d, index) => (
                  <tr key={`${d.name}-${index}`}>
                    <td className="qm-strong">{d.name}</td>
                    <td>{defectCategoryOf(d.category)?.label || d.category || d.categoryLabel || '—'}</td>
                    <td><StatusPill label={d.severity || 'Major'} tone={d.severity === 'Critical' ? 'danger' : d.severity === 'Minor' ? 'good' : 'warning'} /></td>
                    <td className="right qm-mono">{d.qty ?? d.count ?? 0}</td>
                    <td>{d.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {photos.length > 0 && (
        <section className="qm-detail-section">
          <h4>Defect photos</h4>
          <div className="qm-photo-strip">
            {photos.map((photo, index) => (
              // A photo is a Firebase Storage download URL (with a small `preview`
              // for the tile); a check written earlier may still carry a data URL,
              // which `photoFullSrc` / `photoSrc` read the same way.
              <a
                className="qm-photo"
                key={`${photo.path || photo.name}-${index}`}
                href={photoFullSrc(photo)}
                target="_blank"
                rel="noreferrer"
                title={photo.name}
              >
                <img src={photoSrc(photo)} alt={photo.name} loading="lazy" />
              </a>
            ))}
          </div>
        </section>
      )}

      {row.remarks && (
        <section className="qm-detail-section">
          <h4>Remarks</h4>
          <p className="qm-detail-remarks">{row.remarks}</p>
        </section>
      )}

      <section className="qm-detail-section">
        <h4>Inspection history &amp; rework</h4>
        {rework.length === 0 ? (
          <EmptyState icon="🛠️" title="No rework raised" message="Nothing from this inspection has been sent to rework." />
        ) : (
          <ul className="qm-history-list">
            {rework.map((job) => {
              const figures = reworkFigures(job);
              return (
                <li key={job.id}>
                  <div>
                    <strong>{job.rework_id || job.id}</strong>
                    <span className="qm-sub">{job.defect_type} · {job.department} · {job.operator || 'unassigned'}</span>
                  </div>
                  <div className="qm-history-figures">
                    <span>Rework {figures.qty}</span>
                    <span>Passed {figures.passed}</span>
                    <span>Pending {figures.pending}</span>
                    <StatusPill label={reworkStatusOf(job)} tone={reworkStatusOf(job) === 'Completed' ? 'success' : 'warning'} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="qm-audit-note">
          <strong>Audit trail</strong>
          <span>
            Recorded by {row.raw?.createdBy || 'an unknown user'}
            {row.raw?.createdAt ? ` on ${new Date(row.raw.createdAt).toLocaleString()}` : ''}
            {row.raw?.updatedBy ? ` · last changed by ${row.raw.updatedBy}` : ''}
            {row.raw?.updatedAt ? ` on ${new Date(row.raw.updatedAt).toLocaleString()}` : ''}.
          </span>
        </div>
        <p className="qm-sub">
          Defect catalogue entries: {library.length}. Every change to this record is written to the ERP audit log.
        </p>
      </section>
    </Modal>
  );
}

function Detail({ label, value, mono = false }) {
  const text = value === undefined || value === null || value === '' ? '—' : String(value);
  return (
    <div className="qm-detail-item">
      <span>{label}</span>
      <strong className={mono ? 'qm-mono' : ''}>{text}</strong>
    </div>
  );
}

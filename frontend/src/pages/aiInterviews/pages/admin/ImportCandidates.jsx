import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileSpreadsheet, Save, Upload, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { Field, Loading, Modal, More, Notice, Stepper, useLoad } from '../../components/ui';

const B = '/app/ai-interviews';
const NEEDED = { name: 'Name', email: 'Email' };
const OPTIONAL = {
  phone: 'Mobile',
  applied_role: 'Job applied for',
  location: 'City',
  current_role: 'Current job',
  current_company: 'Current company',
  experience: 'Experience',
  external_ref: 'Apna candidate ID',
  matched: 'Matched?',
  first_name: 'First name',
  last_name: 'Last name',
};
const LABELS = { ...NEEDED, ...OPTIONAL };

/** Upload the Apna sheet in three steps: choose the file, check what was found, send the interviews. */
export default function ImportCandidates() {
  const nav = useNavigate();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [source, setSource] = useState('apna');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState(null);
  const history = useLoad(() => api('/admin/candidates/imports'), [result]);

  const step = result ? 3 : preview ? 1 : 0;

  const choose = async (f) => {
    setFile(f);
    setPreview(null);
    setResult(null);
    setError('');
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const p = await api('/admin/candidates/imports/preview', { method: 'POST', body: fd });
      setPreview(p);
      setMapping(p.mapping);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('mapping', JSON.stringify(mapping));
      fd.append('source', source);
      setResult(await api('/admin/candidates/imports', { method: 'POST', body: fd }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const restart = () => {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const colIndex = (h) => preview?.headers.indexOf(h);
  const hasName = mapping.name || mapping.first_name;
  const ready = mapping.email && hasName;

  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      <Link to={`${B}/candidates`} className="small">
        <ArrowLeft size={14} style={{ verticalAlign: -2 }} /> Candidates
      </Link>
      <div className="page-head" style={{ marginBottom: 4 }}>
        <div>
          <h1>Upload the Excel sheet</h1>
          <p>Upload the Excel sheet of matched candidates from Apna. Everyone in it is saved, sorted by the job they applied for. You send the interviews after that.</p>
        </div>
      </div>
      <Stepper steps={['Choose the file', 'Check the list', 'Save the candidates']} current={result ? 3 : step === 1 ? (ready ? 2 : 1) : 0} />

      {error && <Notice tone="error">{error}</Notice>}

      {/* Step 1: choose the file */}
      {step === 0 && (
        <div className="card pad">
          <input ref={fileRef} type="file" accept=".xlsx,.csv" onChange={(e) => choose(e.target.files[0] || null)} style={{ display: 'none' }} />
          <div
            className={`drop ${over ? 'over' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => !busy && fileRef.current?.click()}
            onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              if (e.dataTransfer.files[0]) choose(e.dataTransfer.files[0]);
            }}
          >
            {busy ? <span className="spinner" /> : <Upload size={30} color="var(--brand)" />}
            <b>{busy ? `Reading ${file?.name || 'the file'}…` : 'Choose the Excel file from Apna'}</b>
            <span>or drag it here · .xlsx or .csv</span>
          </div>
        </div>
      )}

      {/* Step 2 and 3: check, then send */}
      {step === 1 && preview && (
        <>
          <div className="card">
            <div className="card-head">
              <h2>
                We found <span style={{ color: 'var(--brand)' }}>{preview.rows_total}</span> {preview.rows_total === 1 ? 'person' : 'people'} in “{file?.name}”
              </h2>
              <button className="btn ghost sm" onClick={restart}>Choose another file</button>
            </div>
            <div className="card-body stack">
              <div className="found">
                {['name', 'email', 'phone', 'applied_role', 'location', 'experience'].map((f) => {
                  const col = f === 'name' ? mapping.name || mapping.first_name : mapping[f];
                  const needed = f in NEEDED;
                  if (!col && !needed) return null;
                  return (
                    <div key={f} className={col ? '' : 'miss'}>
                      {col ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                      <b>{LABELS[f]}</b>
                      <span className="col">{col ? `from “${col}”` : 'not found: choose below'}</span>
                    </div>
                  );
                })}
              </div>

              <div className="table-wrap" style={{ border: '1px solid var(--line-2)', borderRadius: 8 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Mobile</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sample.slice(0, 5).map((row, i) => (
                      <tr key={i}>
                        <td>{row[colIndex(mapping.name)] || [row[colIndex(mapping.first_name)], row[colIndex(mapping.last_name)]].filter(Boolean).join(' ') || <span className="muted">—</span>}</td>
                        <td>{row[colIndex(mapping.email)] || <span className="muted">—</span>}</td>
                        <td>{row[colIndex(mapping.phone)] || <span className="muted">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="help">The first {Math.min(5, preview.sample.length)} people are shown. Rows without a proper email are skipped, and we tell you which ones.</p>

              <More title="Wrong column? Change which column is which" open={!mapping.email || !hasName}>
                <div className="grid3">
                  {Object.entries(LABELS).map(([field, label]) => (
                    <Field key={field} label={label} hint={field in NEEDED ? 'needed' : 'optional'}>
                      <select className="input" value={mapping[field] || ''} onChange={(e) => setMapping({ ...mapping, [field]: e.target.value || undefined })}>
                        <option value="">— not in the file —</option>
                        {preview.headers.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </div>
                <p className="help">
                  Other columns are kept with each candidate. Gender and age are stored but never shown to the people rating answers. “Not Available” counts as empty.
                </p>
              </More>
            </div>
          </div>

          <div className="card pad stack">
            <More title="Where did these candidates come from?">
              <select className="input" style={{ maxWidth: 260 }} value={source} onChange={(e) => setSource(e.target.value)}>
                {['apna', 'naukri', 'linkedin', 'indeed', 'referral', 'other'].map((x) => (
                  <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>
                ))}
              </select>
            </More>
            <p className="help">Someone already in the list (same email) is updated, not added twice. Rows marked “Not matched” are left out.</p>
            <div className="row end">
              <button className="btn primary lg" disabled={!ready || busy} onClick={send}>
                <Save size={16} /> {busy ? 'Saving…' : `Save ${preview.rows_total} candidate${preview.rows_total === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Step 4: done */}
      {result && (
        <div className="card">
          <div className="big-result">
            <CheckCircle2 size={34} color="var(--green)" />
            <div className="n">{result.saved}</div>
            <div style={{ fontSize: 17, fontWeight: 600 }}>{result.saved === 1 ? 'candidate saved' : 'candidates saved'}</div>
            <p className="muted" style={{ marginTop: 6 }}>
              {result.created} new{result.updated ? `, ${result.updated} already in the list (updated)` : ''}.
              {result.roles?.length > 0 && ` Roles: ${result.roles.join(', ')}.`}
            </p>
            <p style={{ marginTop: 10 }}>
              <b>Next:</b> open Candidates, pick a role, tick the candidates and send them the AI interview.
            </p>
            <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
              <button className="btn primary" onClick={() => nav(result.roles?.length === 1 ? `${B}/candidates?role=${encodeURIComponent(result.roles[0])}&show=not_sent` : `${B}/candidates?show=not_sent`)}>
                Go to candidates
              </button>
              <button className="btn" onClick={restart}>Upload another file</button>
            </div>
          </div>
          {result.skipped.length > 0 && (
            <div className="card-body" style={{ borderTop: '1px solid var(--line-2)' }}>
              <h3 style={{ marginBottom: 8 }}>
                {result.skipped.length} row{result.skipped.length > 1 ? 's were' : ' was'} skipped
              </h3>
              <SkippedTable rows={result.skipped} />
            </div>
          )}
        </div>
      )}

      <More title={`Earlier uploads${history.data?.imports?.length ? ` (${history.data.imports.length})` : ''}`}>
        {history.loading && !history.data ? (
          <Loading />
        ) : !history.data?.imports.length ? (
          <div className="empty">
            <FileSpreadsheet size={30} />
            <div>No uploads yet</div>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th className="right">Saved</th>
                  <th className="right">Skipped</th>
                  <th>By</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {history.data.imports.map((b) => (
                  <tr key={b.id} className="click" onClick={() => setViewing(b.id)}>
                    <td className="name">{b.filename}</td>
                    <td className="right">{b.rows_created}</td>
                    <td className="right">{b.rows_skipped}</td>
                    <td>{b.uploaded_by}</td>
                    <td className="nowrap">{fmtDateTime(b.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </More>
      {viewing && <ImportDetail id={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function SkippedTable({ rows }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto', border: '1px solid var(--line-2)', borderRadius: 8 }}>
      <table className="table">
        <thead>
          <tr>
            <th>Row</th>
            <th>Name</th>
            <th>Email</th>
            <th>Why it was skipped</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => (
            <tr key={i}>
              <td>{s.row}</td>
              <td>{s.name || '—'}</td>
              <td>{s.email || '—'}</td>
              <td>{s.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ImportDetail({ id, onClose }) {
  const { data, loading } = useLoad(() => api(`/admin/candidates/imports/${id}`), [id]);
  const imp = data?.import;
  return (
    <Modal title={imp ? imp.filename : 'Upload'} onClose={onClose} wide>
      {loading || !imp ? (
        <Loading />
      ) : (
        <>
          <p>
            <CheckCircle2 size={15} color="var(--green)" style={{ verticalAlign: -2 }} /> {imp.rows_created} saved, {imp.rows_skipped} skipped, out of {imp.rows_total} rows.
          </p>
          {imp.report?.skipped?.length > 0 && <SkippedTable rows={imp.report.skipped} />}
        </>
      )}
    </Modal>
  );
}

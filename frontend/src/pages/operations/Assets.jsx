import { formatDay } from '../../utils/dateTime';
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Monitor, Plus, Search, Filter, X, CheckCircle,
  Edit2, RotateCcw, Laptop, Smartphone, Car, Package,
  Armchair, Printer as PrinterIcon, Wifi, HardDrive, AlertCircle, ArrowLeft, RefreshCw
} from 'lucide-react';
import EmployeePicker from '../../components/common/EmployeePicker';
import { assetApi } from '../../services/assetApi';

// ── Asset type config ──────────────────────────────────────────────────────
const ASSET_TYPES = [
  { value: 'Laptop',          label: 'Laptop',           Icon: Laptop },
  { value: 'Desktop',         label: 'Desktop',          Icon: Monitor },
  { value: 'Mobile Phone',    label: 'Mobile Phone',     Icon: Smartphone },
  { value: 'Vehicle',         label: 'Vehicle',          Icon: Car },
  { value: 'Furniture',       label: 'Furniture',        Icon: Armchair },
  { value: 'Printer',         label: 'Printer',          Icon: PrinterIcon },
  { value: 'Network Device',  label: 'Network Device',   Icon: Wifi },
  { value: 'Storage Device',  label: 'Storage Device',   Icon: HardDrive },
  { value: 'Other',           label: 'Other',            Icon: Package },
];

const CONDITIONS   = ['Excellent', 'Good', 'Fair', 'Needs Repair', 'Damaged'];
const STATUSES     = ['Assigned', 'Available', 'Under Maintenance', 'Damaged', 'Lost'];

const STORAGE_KEY  = 'hrms_assets_v1_legacy';

function loadAssets() { return []; } // legacy stub — now uses API
function saveAssets(list) {} // noop

const nextId = (list) => `AST-${String((list.length + 1)).padStart(4, '0')}`;

function statusColor(s) {
  if (s === 'Assigned')           return { bg: 'var(--bg-dbeafe)', color: 'var(--ink-2563eb)' };
  if (s === 'Available')          return { bg: 'var(--bg-dcfce7)', color: 'var(--ink-059669)' };
  if (s === 'Under Maintenance')  return { bg: 'var(--bg-fef3c7)', color: 'var(--ink-d97706)' };
  if (s === 'Damaged')            return { bg: 'var(--bg-ffedd5)', color: 'var(--ink-ea580c)' };
  if (s === 'Lost')               return { bg: 'var(--bg-fee2e2)', color: 'var(--ink-ef4444)' };
  return { bg: 'var(--bg-f1f5f9)', color: 'var(--ink-64748b)' };
}

function conditionColor(c) {
  if (c === 'Excellent' || c === 'Good') return '#059669';
  if (c === 'Fair')                      return '#d97706';
  return '#ef4444';
}

const emptyForm = {
  assetType: 'Laptop', assetName: '', serialNo: '', employeeName: '',
  employeeId: '', department: '', dateIssued: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
  dateReturned: '', condition: 'Good', status: 'Assigned', notes: ''
};

// ── Toast ──────────────────────────────────────────────────────────────────
function Toast({ message, onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div style={{ position:'fixed', top:'20px', right:'24px', zIndex:9999, padding:'12px 20px',
      borderRadius:'8px', fontSize:'14px', fontWeight:500, backgroundColor:'var(--bg-dcfce7)', color:'var(--ink-059669)',
      border:'1px solid #6ee7b7', boxShadow:'0 4px 12px rgba(0,0,0,0.1)', display:'flex', alignItems:'center', gap:'8px' }}>
      <CheckCircle size={16} /> {message}
    </div>
  );
}

// ── AssetForm Modal ────────────────────────────────────────────────────────
function AssetFormModal({ initial, onSave, onClose }) {
  const [form, setForm] = useState(initial || emptyForm);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const isEdit = !!initial?.id;

  const handleEmployeeSelect = (emp) => {
    setSelectedEmp(emp);
    if (emp) {
      setForm(f => ({
        ...f,
        rawEmployeeId: emp.id,
        employeeName: emp.name,
        employeeId: emp.employee_code || emp.id,
        department: emp.department || ''
      }));
    } else {
      setForm(f => ({
        ...f,
        rawEmployeeId: null,
        employeeName: '',
        employeeId: '',
        department: ''
      }));
    }
  };

  const handleSave = () => {
    if (!form.assetName.trim()) { alert('Asset name is required.'); return; }
    if (form.status === 'Assigned' && !form.employeeName.trim()) { alert('Employee name is required when status is Assigned.'); return; }
    onSave(form);
  };

  const labelStyle = { fontSize: '13px', fontWeight: 600, color: 'var(--ink-374151)', marginBottom: '6px', display: 'block' };
  const inputStyle = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid var(--line-d1d5db)', borderRadius: '6px', fontSize: '13px', outline: 'none', fontFamily: 'inherit' };

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={onClose}>
      <div style={{ background:'var(--bg-ffffff)', borderRadius:'12px', width:'100%', maxWidth:'560px', maxHeight:'90vh', overflowY:'auto', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }} onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div style={{ padding:'20px 24px', borderBottom:'1px solid var(--line-e5e7eb)', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <h3 style={{ margin:0, fontSize:'18px', fontWeight:700, color:'var(--ink-0f172a)' }}>{isEdit ? 'Edit Asset' : 'Add New Asset'}</h3>
          <button onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--ink-6b7280)', padding:'4px' }}><X size={20} /></button>
        </div>

        <div style={{ padding:'24px', display:'grid', gap:'16px' }}>
          {/* Asset Type */}
          <div>
            <label style={labelStyle}>Asset Type *</label>
            <div style={{ display:'flex', gap:'8px', flexWrap:'wrap' }}>
              {ASSET_TYPES.map(({ value, label, Icon }) => (
                <button key={value} onClick={() => set('assetType', value)}
                  style={{ padding:'8px 12px', border:`2px solid ${form.assetType === value ? '#2563eb' : 'var(--line-e5e7eb)'}`,
                    borderRadius:'8px', background: form.assetType === value ? 'var(--bg-eff6ff)' : 'var(--bg-ffffff)',
                    color: form.assetType === value ? 'var(--ink-2563eb)' : 'var(--ink-374151)',
                    fontSize:'12px', fontWeight:500, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px' }}>
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px' }}>
            <div>
              <label style={labelStyle}>Asset Name *</label>
              <input style={inputStyle} placeholder="e.g. MacBook Pro 14" value={form.assetName} onChange={e => set('assetName', e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Serial / Tag No.</label>
              <input style={inputStyle} placeholder="e.g. SN-20240001" value={form.serialNo} onChange={e => set('serialNo', e.target.value)} />
            </div>
          </div>

          {/* Status */}
          <div>
            <label style={labelStyle}>Status</label>
            <select style={inputStyle} value={form.status} onChange={e => set('status', e.target.value)}>
              {STATUSES.map(s => <option key={s}>{s}</option>)}
            </select>
          </div>

          {/* Employee details — shown when Assigned */}
          {form.status === 'Assigned' && (
            <div style={{ background:'var(--bg-f8fafc)', border:'1px solid var(--line-e5e7eb)', borderRadius:'8px', padding:'16px', display:'grid', gap:'12px' }}>
              <div style={{ fontSize:'13px', fontWeight:600, color:'var(--ink-374151)', display:'flex', alignItems:'center', gap:'6px' }}>
                <Monitor size={14} color="#2563eb" /> Assign to Active Employee *
              </div>
              <EmployeePicker 
                label="Search Employee by Name, Code, or Dept *" 
                required 
                value={selectedEmp || (form.employeeName ? { name: form.employeeName, employee_code: form.employeeId, department: form.department } : null)}
                onChange={handleEmployeeSelect} 
              />
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px' }}>
                <div>
                  <label style={labelStyle}>Employee ID</label>
                  <input style={{ ...inputStyle, background: 'var(--bg-f1f5f9)' }} readOnly placeholder="Auto-filled" value={form.employeeId} />
                </div>
                <div>
                  <label style={labelStyle}>Department</label>
                  <input style={{ ...inputStyle, background: 'var(--bg-f1f5f9)' }} readOnly placeholder="Auto-filled" value={form.department} />
                </div>
              </div>
            </div>
          )}

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px' }}>
            <div>
              <label style={labelStyle}>Date Issued</label>
              <input type="date" style={inputStyle} value={form.dateIssued} onChange={e => set('dateIssued', e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Date Returned</label>
              <input type="date" style={inputStyle} value={form.dateReturned} onChange={e => set('dateReturned', e.target.value)} />
            </div>
          </div>

          <div>
            <label style={labelStyle}>Condition</label>
            <select style={inputStyle} value={form.condition} onChange={e => set('condition', e.target.value)}>
              {CONDITIONS.map(c => <option key={c}>{c}</option>)}
            </select>
          </div>

          <div>
            <label style={labelStyle}>Notes</label>
            <textarea style={{ ...inputStyle, resize:'vertical' }} rows={3} placeholder="Any remarks about this asset…" value={form.notes} onChange={e => set('notes', e.target.value)} />
          </div>
        </div>

        <div style={{ padding:'16px 24px', borderTop:'1px solid var(--line-e5e7eb)', display:'flex', justifyContent:'flex-end', gap:'12px' }}>
          <button onClick={onClose} style={{ padding:'10px 20px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer', fontSize:'14px', fontWeight:500 }}>Cancel</button>
          <button onClick={handleSave} style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontSize:'14px', fontWeight:600 }}>
            {isEdit ? 'Update Asset' : 'Add Asset'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main Assets page ───────────────────────────────────────────────────────
export default function Assets() {
  const navigate = useNavigate();
  const [assets,       setAssets]       = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [refreshing,   setRefreshing]   = useState(false);
  const [search,       setSearch]       = useState('');
  const [typeFilter,   setTypeFilter]   = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [showModal,    setShowModal]    = useState(false);
  const [editAsset,    setEditAsset]    = useState(null);
  const [toast,        setToast]        = useState(null);
  const [viewAsset,    setViewAsset]    = useState(null);
  const [stats,        setStats]        = useState({ total: 0, assigned: 0, available: 0, issues: 0 });

  const showToast = (msg) => setToast(msg);

  const fetchAssets = useCallback(async () => {
    try {
      setRefreshing(true);
      const params = {};
      if (typeFilter !== 'All') params.asset_type = typeFilter;
      if (statusFilter !== 'All') params.status = statusFilter;
      if (search) params.search = search;
      const [assetsRes, statsRes] = await Promise.all([
        assetApi.getAssets(params),
        assetApi.getStats(),
      ]);
      if (assetsRes.data.success) setAssets(assetsRes.data.data || []);
      if (statsRes.data.success) setStats(statsRes.data.data || {});
    } catch (err) {
      console.error('Assets fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [typeFilter, statusFilter, search]);

  useEffect(() => { fetchAssets(); }, [fetchAssets]);

  const persist = async () => {}; // no-op, kept for compat

  const handleAdd = async (form) => {
    try {
      const payload = {
        asset_type: form.assetType,
        asset_name: form.assetName,
        serial_no: form.serialNo,
        condition_status: form.condition,
        status: form.status,
        notes: form.notes,
        assigned_to_user_id: form.rawEmployeeId || null,
        assigned_date: form.dateIssued || null,
      };
      await assetApi.createAsset(payload);
      setShowModal(false);
      showToast(`Asset "${form.assetName}" added successfully.`);
      fetchAssets();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to create asset');
    }
  };

  const handleEdit = async (form) => {
    try {
      const payload = {
        asset_type: form.assetType,
        asset_name: form.assetName,
        serial_no: form.serialNo,
        condition_status: form.condition,
        status: form.status,
        notes: form.notes,
        assigned_to_user_id: form.rawEmployeeId || null,
      };
      await assetApi.updateAsset(editAsset.id, payload);
      setEditAsset(null);
      showToast(`Asset "${form.assetName}" updated.`);
      fetchAssets();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update asset');
    }
  };

  const handleReturn = async (id) => {
    try {
      await assetApi.returnAsset(id, { return_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) });
      showToast('Asset marked as returned.');
      fetchAssets();
    } catch (err) {
      showToast('Failed to return asset');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this asset record?')) return;
    try {
      await assetApi.deleteAsset(id);
      showToast('Asset deleted.');
      if (viewAsset?.id === id) setViewAsset(null);
      fetchAssets();
    } catch (err) {
      showToast('Failed to delete');
    }
  };

  // Map API fields to display fields
  const mapAsset = (a) => ({
    ...a,
    assetType: a.asset_type || 'Other',
    assetName: a.asset_name || a.assetName || '',
    serialNo: a.serial_no || '',
    condition: a.condition_status || a.condition || 'Good',
    employeeName: a.assigned_first ? `${a.assigned_first} ${a.assigned_last}` : (a.employeeName || ''),
    employeeId: a.employee_code || a.employeeId || '',
    department: a.department_name || a.department || '',
    dateIssued: a.assigned_date || a.dateIssued || '',
  });

  // Filter on client side (already filtered server-side, but for instant UI)
  const filtered = assets.map(mapAsset).filter(a => {
    const q = search.toLowerCase();
    const matchSearch = !q || a.assetName.toLowerCase().includes(q) || a.employeeName?.toLowerCase().includes(q) || a.serialNo?.toLowerCase().includes(q) || String(a.id).includes(q);
    const matchType   = typeFilter   === 'All' || a.assetType   === typeFilter;
    const matchStatus = statusFilter === 'All' || a.status      === statusFilter;
    return matchSearch && matchType && matchStatus;
  });

  // KPIs from stats endpoint
  const kpiTotal    = stats.total || assets.length;
  const kpiAssigned = stats.assigned || assets.filter(a => a.status === 'Assigned').length;
  const kpiAvail    = stats.available || assets.filter(a => a.status === 'Available').length;
  const kpiIssue    = stats.issues || assets.filter(a => ['Damaged','Lost','Under Maintenance'].includes(a.status)).length;

  const fmtDate = (d) => { try { return d ? formatDay(d) : '—'; } catch { return d || '—'; } };

  return (
    <div style={{ padding:'24px', fontFamily:'"Inter", sans-serif', background:'var(--bg-f8fafc)', minHeight:'100vh' }}>
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}

      {/* Add/Edit modal */}
      {showModal && <AssetFormModal onSave={handleAdd}  onClose={() => setShowModal(false)} />}
      {editAsset  && <AssetFormModal initial={editAsset} onSave={handleEdit} onClose={() => setEditAsset(null)} />}

      {/* Detail sidebar */}
      {viewAsset && (() => {
        const a = viewAsset;
        const sc = statusColor(a.status);
        const TypeIcon = ASSET_TYPES.find(t => t.value === a.assetType)?.Icon || Package;
        return (
          <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.3)', zIndex:900, display:'flex', justifyContent:'flex-end' }} onClick={() => setViewAsset(null)}>
            <div style={{ width:'360px', background:'var(--bg-ffffff)', height:'100%', overflowY:'auto', boxShadow:'-8px 0 32px rgba(0,0,0,0.12)', padding:'24px' }} onClick={e => e.stopPropagation()}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'24px' }}>
                <h3 style={{ margin:0, fontSize:'18px', fontWeight:700, color:'var(--ink-0f172a)' }}>Asset Details</h3>
                <button onClick={() => setViewAsset(null)} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--ink-6b7280)' }}><X size={20} /></button>
              </div>
              {/* Asset icon + name */}
              <div style={{ display:'flex', alignItems:'center', gap:'16px', marginBottom:'24px' }}>
                <div style={{ width:'56px', height:'56px', borderRadius:'12px', background:'var(--bg-eff6ff)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                  <TypeIcon size={28} color="#2563eb" />
                </div>
                <div>
                  <div style={{ fontSize:'18px', fontWeight:700, color:'var(--ink-0f172a)' }}>{a.assetName}</div>
                  <div style={{ fontSize:'13px', color:'var(--ink-64748b)' }}>{a.assetType} · {a.id}</div>
                </div>
              </div>
              <span style={{ ...sc, padding:'4px 12px', borderRadius:'20px', fontSize:'12px', fontWeight:600, marginBottom:'20px', display:'inline-block' }}>{a.status}</span>
              {/* Fields */}
              {[
                ['Serial / Tag No.', a.serialNo || '—'],
                ['Condition', a.condition],
                ['Assigned To', a.employeeName || '—'],
                ['Employee ID', a.employeeId || '—'],
                ['Department', a.department || '—'],
                ['Date Issued', fmtDate(a.dateIssued)],
                ['Date Returned', fmtDate(a.dateReturned)],
              ].map(([label, value]) => (
                <div key={label} style={{ display:'flex', justifyContent:'space-between', padding:'10px 0', borderBottom:'1px solid var(--line-f1f5f9)', fontSize:'13px' }}>
                  <span style={{ color:'var(--ink-64748b)' }}>{label}</span>
                  <span style={{ fontWeight:500, color:'var(--ink-0f172a)', textAlign:'right', maxWidth:'180px' }}>{value}</span>
                </div>
              ))}
              {a.notes && (
                <div style={{ marginTop:'16px' }}>
                  <div style={{ fontSize:'13px', fontWeight:600, color:'var(--ink-374151)', marginBottom:'6px' }}>Notes</div>
                  <div style={{ fontSize:'13px', color:'var(--ink-475569)', background:'var(--bg-f8fafc)', border:'1px solid var(--line-e5e7eb)', borderRadius:'6px', padding:'10px' }}>{a.notes}</div>
                </div>
              )}
              <div style={{ marginTop:'24px', display:'flex', gap:'8px' }}>
                <button onClick={() => { setEditAsset(a); setViewAsset(null); }}
                  style={{ flex:1, padding:'10px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer', fontSize:'13px', fontWeight:500, display:'flex', alignItems:'center', justifyContent:'center', gap:'6px' }}>
                  <Edit2 size={14} /> Edit
                </button>
                {a.status === 'Assigned' && (
                  <button onClick={() => { handleReturn(a.id); setViewAsset(null); }}
                    style={{ flex:1, padding:'10px', border:'none', borderRadius:'8px', background:'#059669', color:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:500, display:'flex', alignItems:'center', justifyContent:'center', gap:'6px' }}>
                    <RotateCcw size={14} /> Mark Returned
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Page Header ──────────────────────────────────────────────────── */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:'24px', flexWrap:'wrap', gap:'16px' }}>
        <div style={{ display:'flex', alignItems:'center', gap:'12px' }}>
          <button 
            type="button" 
            onClick={() => navigate(-1)}
            style={{ display:'inline-flex', alignItems:'center', gap:'6px', background:'var(--bg-ffffff)', border:'1px solid var(--line-cbd5e1)', borderRadius:'6px', padding:'6px 12px', fontSize:'13px', cursor:'pointer', color:'var(--ink-334155)', fontWeight:500 }}
            title="Go Back"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <h1 style={{ margin:'0 0 4px', fontSize:'24px', fontWeight:800, color:'var(--ink-0f172a)' }}>Asset Management</h1>
            <p style={{ margin:0, color:'var(--ink-64748b)', fontSize:'14px' }}>Track company assets — what's assigned to whom, when, and in what condition.</p>
          </div>
        </div>
        <button onClick={() => setShowModal(true)}
          style={{ padding:'10px 20px', background:'#2563eb', color:'#fff', border:'none', borderRadius:'8px', fontSize:'14px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'8px' }}>
          <Plus size={16} /> Add Asset
        </button>
      </div>

      {/* ── KPI Cards ────────────────────────────────────────────────────── */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:'16px', marginBottom:'24px' }}>
        {[
          { label:'Total Assets',   value:kpiTotal,    bg:'var(--bg-eff6ff)', color:'var(--ink-2563eb)', Icon:Monitor },
          { label:'Assigned',       value:kpiAssigned, bg:'var(--bg-dbeafe)', color:'var(--ink-1d4ed8)', Icon:Monitor },
          { label:'Available',      value:kpiAvail,    bg:'var(--bg-dcfce7)', color:'var(--ink-059669)', Icon:CheckCircle },
          { label:'Issues',         value:kpiIssue,    bg:'var(--bg-fee2e2)', color:'var(--ink-ef4444)', Icon:AlertCircle },
        ].map(({ label, value, bg, color, Icon }) => (
          <div key={label} style={{ background:'var(--bg-ffffff)', border:'1px solid var(--line-e5e7eb)', borderRadius:'10px', padding:'16px', display:'flex', alignItems:'center', gap:'16px', boxShadow:'0 1px 3px rgba(0,0,0,0.05)' }}>
            <div style={{ width:'44px', height:'44px', borderRadius:'10px', background:bg, display:'flex', alignItems:'center', justifyContent:'center' }}>
              <Icon size={20} color={color} />
            </div>
            <div>
              <div style={{ fontSize:'24px', fontWeight:800, color:'var(--ink-0f172a)' }}>{value}</div>
              <div style={{ fontSize:'12px', color:'var(--ink-64748b)' }}>{label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* ── Filters & Table ──────────────────────────────────────────────── */}
      <div style={{ background:'var(--bg-ffffff)', border:'1px solid var(--line-e5e7eb)', borderRadius:'12px', overflow:'hidden', boxShadow:'0 1px 3px rgba(0,0,0,0.05)' }}>
        {/* Filter bar */}
        <div style={{ padding:'16px', borderBottom:'1px solid var(--line-e5e7eb)', display:'flex', gap:'12px', flexWrap:'wrap', alignItems:'center' }}>
          {/* Search */}
          <div style={{ position:'relative', flex:'1 1 200px' }}>
            <Search size={15} style={{ position:'absolute', left:'12px', top:'50%', transform:'translateY(-50%)', color:'#9ca3af' }} />
            <input type="text" placeholder="Search by name, employee, serial…" value={search} onChange={e => setSearch(e.target.value)}
              style={{ width:'100%', boxSizing:'border-box', padding:'9px 12px 9px 36px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', fontSize:'13px', outline:'none' }} />
          </div>
          {/* Type filter */}
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}
            style={{ padding:'9px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', fontSize:'13px', minWidth:'140px', color:'var(--ink-374151)' }}>
            <option value="All">All Types</option>
            {ASSET_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          {/* Status filter */}
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
            style={{ padding:'9px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', fontSize:'13px', minWidth:'140px', color:'var(--ink-374151)' }}>
            <option value="All">All Statuses</option>
            {STATUSES.map(s => <option key={s}>{s}</option>)}
          </select>
          {/* Clear */}
          {(search || typeFilter !== 'All' || statusFilter !== 'All') && (
            <button onClick={() => { setSearch(''); setTypeFilter('All'); setStatusFilter('All'); }}
              style={{ background:'none', border:'none', color:'var(--ink-2563eb)', fontSize:'13px', cursor:'pointer', fontWeight:500, whiteSpace:'nowrap' }}>Clear Filters</button>
          )}
          <span style={{ marginLeft:'auto', fontSize:'13px', color:'var(--ink-64748b)' }}>{filtered.length} records</span>
        </div>

        {/* Table */}
        <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
            <thead>
              <tr style={{ background:'var(--bg-f9fafb)', borderBottom:'1px solid var(--line-e5e7eb)', textAlign:'left' }}>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600 }}>Asset</th>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600 }}>Type</th>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600 }}>Assigned To</th>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600 }}>Department</th>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600 }}>Date Issued</th>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600 }}>Condition</th>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600 }}>Status</th>
                <th style={{ padding:'12px 16px', color:'var(--ink-6b7280)', fontWeight:600, textAlign:'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan="8" style={{ textAlign:'center', padding:'48px', color:'#9ca3af' }}>
                  {assets.length === 0 ? 'No assets yet. Click "Add Asset" to get started.' : 'No assets match your filters.'}
                </td></tr>
              ) : filtered.map(a => {
                const sc       = statusColor(a.status);
                const TypeIcon = ASSET_TYPES.find(t => t.value === a.assetType)?.Icon || Package;
                return (
                  <tr key={a.id} style={{ borderBottom:'1px solid var(--line-f3f4f6)' }} onMouseEnter={e => e.currentTarget.style.background='var(--bg-f9fafb)'} onMouseLeave={e => e.currentTarget.style.background='transparent'}>
                    <td style={{ padding:'12px 16px' }}>
                      <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                        <div style={{ width:'36px', height:'36px', borderRadius:'8px', background:'var(--bg-eff6ff)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                          <TypeIcon size={18} color="#2563eb" />
                        </div>
                        <div>
                          <div style={{ fontWeight:600, color:'var(--ink-0f172a)' }}>{a.assetName}</div>
                          <div style={{ fontSize:'11px', color:'#9ca3af' }}>{a.id}{a.serialNo ? ` · ${a.serialNo}` : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding:'12px 16px', color:'var(--ink-374151)' }}>{a.assetType}</td>
                    <td style={{ padding:'12px 16px' }}>
                      {a.employeeName ? (
                        <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                          <div style={{ width:'32px', height:'32px', borderRadius:'50%', background:'var(--bg-dbeafe)', color:'var(--ink-1d4ed8)', fontWeight:700, fontSize:'12px', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, border:'1px solid var(--line-bfdbfe)' }}>
                            {a.employeeName.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight:600, color:'var(--ink-0f172a)' }}>{a.employeeName}</div>
                            <div style={{ fontSize:'11px', color:'var(--ink-64748b)' }}>
                              <span style={{ fontWeight:500, color:'var(--ink-2563eb)' }}>{a.employeeId || 'Assigned'}</span>
                              {a.department ? ` • ${a.department}` : ''}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <span style={{ display:'inline-flex', alignItems:'center', gap:'4px', color:'var(--ink-64748b)', fontSize:'12px', background:'var(--bg-f1f5f9)', padding:'3px 8px', borderRadius:'6px' }}>
                          In Stock / Available
                        </span>
                      )}
                    </td>
                    <td style={{ padding:'12px 16px', color:'var(--ink-374151)' }}>{a.department || '—'}</td>
                    <td style={{ padding:'12px 16px', color:'var(--ink-374151)', whiteSpace:'nowrap' }}>{fmtDate(a.dateIssued)}</td>
                    <td style={{ padding:'12px 16px' }}>
                      <span style={{ color: conditionColor(a.condition), fontWeight:500, fontSize:'12px' }}>● {a.condition}</span>
                    </td>
                    <td style={{ padding:'12px 16px' }}>
                      <span style={{ ...sc, padding:'4px 10px', borderRadius:'20px', fontSize:'12px', fontWeight:600, whiteSpace:'nowrap' }}>{a.status}</span>
                    </td>
                    <td style={{ padding:'12px 16px', textAlign:'right' }}>
                      <div style={{ display:'flex', gap:'6px', justifyContent:'flex-end' }}>
                        <button onClick={() => setViewAsset(a)} title="View"
                          style={{ padding:'6px 10px', border:'1px solid var(--line-e5e7eb)', borderRadius:'6px', background:'var(--bg-ffffff)', cursor:'pointer', fontSize:'12px', color:'var(--ink-374151)', display:'flex', alignItems:'center', gap:'4px' }}>
                          View
                        </button>
                        <button onClick={() => setEditAsset(a)} title="Edit"
                          style={{ padding:'6px 8px', border:'1px solid var(--line-e5e7eb)', borderRadius:'6px', background:'var(--bg-ffffff)', cursor:'pointer', color:'var(--ink-374151)' }}>
                          <Edit2 size={14} />
                        </button>
                        {a.status === 'Assigned' && (
                          <button onClick={() => handleReturn(a.id)} title="Mark as Returned"
                            style={{ padding:'6px 8px', border:'1px solid #6ee7b7', borderRadius:'6px', background:'var(--bg-dcfce7)', cursor:'pointer', color:'var(--ink-059669)' }}>
                            <RotateCcw size={14} />
                          </button>
                        )}
                        <button onClick={() => handleDelete(a.id)} title="Delete"
                          style={{ padding:'6px 8px', border:'1px solid var(--line-fca5a5)', borderRadius:'6px', background:'var(--bg-fee2e2)', cursor:'pointer', color:'var(--ink-ef4444)' }}>
                          <X size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

import { formatDay } from '../../../utils/dateTime';
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  ArrowLeft, Plus, Trash2, Mail, ExternalLink, 
  CheckCircle, AlertCircle, Users, Check, X, ShieldCheck, Laptop,
  Search, Filter, Clock, ChevronUp, ChevronDown
} from 'lucide-react';
import { getEmployees, deleteEmployee, resendInvitation, createEmployee } from '../../../services/employeeApi';
import { sendNotification } from '../../../services/notificationApi';
import '../recruitment/Recruitment.css'; // Reusing mgmt-page styles
import './Onboarding.css';

import ExportMenu from '../../../components/common/ExportMenu';
const HR_TASKS = [
  'Send Welcome Email & Credentials',
  'Collect PAN & Aadhaar / Identity Documents',
  'Verify Educational & Experience Certificates',
  'Submit Bank Account & Payroll Direct Deposit Details'
];

const IT_TASKS = [
  'Create Official Email (@jattamkommerce.com)',
  'Assign Laptop / Hardware Equipment',
  'Configure HRMS & Team Workspace Access',
  'Setup Corporate Security Credentials & 2FA'
];

const VERIFICATION_DOCUMENTS = [
  { id: 'id_proof', label: 'ID Proof (PAN & Aadhaar / Passport)' },
  { id: 'address_proof', label: 'Current Address Proof (Utility / Rent Agreement)' },
  { id: 'education_cert', label: 'Educational Degree & Marksheets' },
  { id: 'previous_relieving', label: 'Previous Relieving Letter & Payslips' },
  { id: 'offer_acceptance', label: 'Signed Offer Letter & Agreement' },
  { id: 'it_asset_allocation', label: 'IT Asset Allocation & Hardware Sign-off' }
];

export default function Onboarding() {
  const navigate = useNavigate();
  const [hires, setHires] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Modal & action state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [resendingId, setResendingId] = useState(null);
  const [actionAlert, setActionAlert] = useState(null);

  // New hire form state with 2 emergency contacts and shift timings
  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    temporary_password: '',
    designation_name: '',
    department_name: '',
    joining_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    emergency_contact_name: '',
    emergency_contact_phone: '',
    emergency_contact_relationship: 'Parent',
    emergency_contact_2_name: '',
    emergency_contact_2_phone: '',
    emergency_contact_2_relationship: 'Spouse',
    shift_name: 'General Day Shift',
    shift_start_time: '09:30:00',
    shift_end_time: '18:30:00'
  });

  // Table & list filter/sort controls
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | COMPLETED | IN_PROGRESS | PENDING
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortField, setSortField] = useState('name');
  const [sortOrder, setSortOrder] = useState('asc'); // asc | desc

  const loadHires = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await getEmployees();
      const emps = res?.data?.employees || (Array.isArray(res?.data) ? res.data : []);
      
      const mapped = emps.map(emp => {
        // Read persisted task state from localStorage if available
        let savedTasks = null;
        let savedDocVerif = {};
        try {
          const raw = localStorage.getItem(`jmk_onboarding_tasks_${emp.id}`);
          if (raw) savedTasks = JSON.parse(raw);
          const rawDoc = localStorage.getItem(`jmk_onboarding_doc_verif_${emp.id}`);
          if (rawDoc) savedDocVerif = JSON.parse(rawDoc);
        } catch {
          // ignore parsing error
        }

        const defaultTasks = {
          hr: [emp.user_status === 'active', false, false, false],
          it: [false, false, false, false]
        };

        const startDateFormatted = emp.joining_date 
          ? formatDay(emp.joining_date)
          : 'Pending';

        return {
          id: emp.id,
          employee_code: emp.employee_code,
          name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.employee_code,
          role: emp.designation_name || 'Team Member',
          department: emp.department_name || 'General',
          email: emp.email,
          phone: emp.phone || '',
          joining_date: emp.joining_date,
          status: emp.status || 'active',
          user_status: emp.user_status,
          start_date: startDateFormatted,
          emergency_contact_name: emp.emergency_contact_name,
          emergency_contact_phone: emp.emergency_contact_phone,
          emergency_contact_relationship: emp.emergency_contact_relationship,
          emergency_contact_2_name: emp.emergency_contact_2_name,
          emergency_contact_2_phone: emp.emergency_contact_2_phone,
          emergency_contact_2_relationship: emp.emergency_contact_2_relationship,
          shift_name: emp.shift_name,
          shift_start_time: emp.shift_start_time,
          shift_end_time: emp.shift_end_time,
          tasks: savedTasks || defaultTasks,
          docVerif: savedDocVerif
        };
      });

      setHires(mapped);
      if (mapped.length > 0) {
        setActiveId(prev => (mapped.some(m => m.id === prev) ? prev : mapped[0].id));
      } else {
        setActiveId(null);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load onboarding employees.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHires();
  }, []);

  const activeHire = hires.find(h => h.id === activeId);

  const toggleTask = (category, index) => {
    if (!activeHire) return;
    const newTasks = { ...activeHire.tasks };
    newTasks[category] = [...newTasks[category]];
    newTasks[category][index] = !newTasks[category][index];

    // Persist to localStorage
    try {
      localStorage.setItem(`jmk_onboarding_tasks_${activeHire.id}`, JSON.stringify(newTasks));
    } catch (e) {
      console.warn('Could not persist task state', e);
    }

    if (newTasks[category][index]) {
      const taskLabel = category === 'hr' ? HR_TASKS[index] : IT_TASKS[index];
      const progress = calculateProgress({ ...activeHire, tasks: newTasks });
      sendNotification({
        employee_id: activeHire.id,
        title: `Onboarding Milestone Verified ✅`,
        message: `Task completed: "${taskLabel}". Your onboarding progress is now ${progress}%.`,
        type: 'onboarding_milestone',
        action_url: '/app/employee/profile'
      });
    }

    setHires(prev => prev.map(h => (h.id === activeHire.id ? { ...h, tasks: newTasks } : h)));
  };

  const calculateProgress = (hire) => {
    if (!hire?.tasks?.hr || !hire?.tasks?.it) return 0;
    const docVerif = hire.docVerif || {};
    const totalDocs = VERIFICATION_DOCUMENTS.length;
    const approvedDocs = VERIFICATION_DOCUMENTS.filter(d => docVerif[d.id] === 'approved').length;
    const total = hire.tasks.hr.length + hire.tasks.it.length + totalDocs;
    const completed = hire.tasks.hr.filter(Boolean).length + hire.tasks.it.filter(Boolean).length + approvedDocs;
    return Math.round((completed / total) * 100);
  };

  const setDocStatus = (docId, status) => {
    if (!activeHire) return;
    const currentDocVerif = activeHire.docVerif || {};
    const newDocVerif = { ...currentDocVerif, [docId]: status };

    try {
      localStorage.setItem(`jmk_onboarding_doc_verif_${activeHire.id}`, JSON.stringify(newDocVerif));
    } catch (e) {
      console.warn('Could not persist doc verification state', e);
    }

    const docObj = VERIFICATION_DOCUMENTS.find(d => d.id === docId);
    const docLabel = docObj ? docObj.label : docId;
    if (status === 'approved') {
      sendNotification({
        employee_id: activeHire.id,
        title: 'Document Approved ✅',
        message: `Your submitted document "${docLabel}" was verified and approved by HR.`,
        type: 'doc_approved',
        action_url: '/app/employee/profile'
      });
    } else if (status === 'revision_requested') {
      sendNotification({
        employee_id: activeHire.id,
        title: 'Document Revision Requested ⚠️',
        message: `HR requested a revision for "${docLabel}". Please upload a clearer copy.`,
        type: 'doc_revision',
        action_url: '/app/employee/profile'
      });
    }

    setHires(prev => prev.map(h => (h.id === activeHire.id ? { ...h, docVerif: newDocVerif } : h)));
  };

  // Delete onboarded employee
  const handleDeleteHire = async (hire) => {
    const confirmed = window.confirm(
      `Are you sure you want to permanently delete employee "${hire.name}" (${hire.employee_code})?\n\nThis will remove their onboarding checklist, attendance records, leaves, and user access.`
    );
    if (!confirmed) return;

    setDeletingId(hire.id);
    setActionAlert(null);
    try {
      const res = await deleteEmployee(hire.id);
      if (res?.success || res?.message) {
        localStorage.removeItem(`jmk_onboarding_tasks_${hire.id}`);
        setActionAlert({
          type: 'success',
          text: `Employee "${hire.name}" was permanently deleted.`
        });
        setHires(prev => prev.filter(h => h.id !== hire.id));
        await loadHires();
      }
    } catch (err) {
      if (err.response?.status === 404 || err.response?.data?.message?.includes('not found')) {
        localStorage.removeItem(`jmk_onboarding_tasks_${hire.id}`);
        setActionAlert({
          type: 'success',
          text: `Employee "${hire.name}" was permanently deleted.`
        });
        setHires(prev => prev.filter(h => h.id !== hire.id));
        await loadHires();
      } else {
        setActionAlert({
          type: 'error',
          text: err.response?.data?.message || `Failed to delete ${hire.name}`
        });
      }
    } finally {
      setDeletingId(null);
    }
  };

  // Send onboarding email
  const handleSendWelcomeEmail = async (hire) => {
    setResendingId(hire.id);
    setActionAlert(null);
    try {
      const res = await resendInvitation(hire.id);
      if (res.success) {
        const isSent = res.data.email_status === 'SENT';
        
        // Auto-check task 0
        const updatedTasks = { ...hire.tasks };
        updatedTasks.hr[0] = true;
        try {
          localStorage.setItem(`jmk_onboarding_tasks_${hire.id}`, JSON.stringify(updatedTasks));
        } catch {
          // ignore
        }
        setHires(prev => prev.map(h => (h.id === hire.id ? { ...h, tasks: updatedTasks } : h)));

        setActionAlert({
          type: isSent ? 'success' : 'warning',
          text: isSent
            ? `Onboarding email sent successfully to ${hire.email} from hr.jattamkommerce@gmail.com!`
            : `Credentials generated for ${hire.name}. Email dispatch pending — manual link available below.`,
          data: res.data,
          hire
        });
      }
    } catch (err) {
      setActionAlert({
        type: 'error',
        text: err.response?.data?.message || `Failed to send onboarding email to ${hire.email}`
      });
    } finally {
      setResendingId(null);
    }
  };

  // Handle Quick Onboard Modal Submission
  const handleQuickOnboard = async (e) => {
    e.preventDefault();
    if (!formData.first_name || !formData.email) {
      alert('First name and email are required.');
      return;
    }

    if (formData.phone && !/^\d{10}$/.test(formData.phone.trim())) {
      alert('Mobile Number must be exactly 10 digits.');
      return;
    }
    if (formData.emergency_contact_phone && !/^\d{10}$/.test(formData.emergency_contact_phone.trim())) {
      alert('Emergency Contact 1 phone must be exactly 10 digits.');
      return;
    }
    if (formData.emergency_contact_2_phone && !/^\d{10}$/.test(formData.emergency_contact_2_phone.trim())) {
      alert('Emergency Contact 2 phone must be exactly 10 digits.');
      return;
    }

    setSubmitting(true);
    setActionAlert(null);
    try {
      const res = await createEmployee({
        first_name: formData.first_name.trim(),
        last_name: formData.last_name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim() || undefined,
        temporary_password: (formData.temporary_password || '').trim() || undefined,
        designation_name: formData.designation_name.trim() || undefined,
        department_name: formData.department_name.trim() || undefined,
        joining_date: formData.joining_date,
        emergency_contact_name: formData.emergency_contact_name.trim() || undefined,
        emergency_contact_phone: formData.emergency_contact_phone.trim() || undefined,
        emergency_contact_relationship: formData.emergency_contact_relationship || undefined,
        emergency_contact_2_name: formData.emergency_contact_2_name.trim() || undefined,
        emergency_contact_2_phone: formData.emergency_contact_2_phone.trim() || undefined,
        emergency_contact_2_relationship: formData.emergency_contact_2_relationship || undefined,
        shift_name: formData.shift_name || 'General Day Shift',
        shift_start_time: formData.shift_start_time || '09:30:00',
        shift_end_time: formData.shift_end_time || '18:30:00',
        status: 'active',
        terms_accepted: true
      });

      if (res.success) {
        setIsModalOpen(false);
        setFormData({
          first_name: '',
          last_name: '',
          email: '',
          phone: '',
          temporary_password: '',
          designation_name: '',
          department_name: '',
          joining_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
          emergency_contact_name: '',
          emergency_contact_phone: '',
          emergency_contact_relationship: 'Parent',
          emergency_contact_2_name: '',
          emergency_contact_2_phone: '',
          emergency_contact_2_relationship: 'Spouse',
          shift_name: 'General Day Shift',
          shift_start_time: '09:30:00',
          shift_end_time: '18:30:00'
        });
        setActionAlert({
          type: 'success',
          text: `Employee "${res.data?.first_name} ${res.data?.last_name || ''}" created. Sign-in: ${res.data?.email || ''} with temporary password ${res.data?.temporary_password || '(see their profile)'}. They will set their own password at first sign-in.`
        });
        await loadHires();
        if (res.data?.id) {
          setActiveId(res.data.id);
        }
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to onboard employee.');
    } finally {
      setSubmitting(false);
    }
  };

  // CSV Export
  const exportColumns = [
    { key: 'employee_code', label: 'Employee Code' },
    { key: 'name', label: 'Full Name' },
    { key: 'email', label: 'Email' },
    { key: 'role', label: 'Role' },
    { key: 'department', label: 'Department' },
    { key: 'start_date', label: 'Joining Date', format: (v) => (v ? String(v).slice(0, 10) : '') },
    { key: 'progress', label: 'Progress %', value: (h) => calculateProgress(h) },
    { key: 'status', label: 'Status' },
    { key: 'emergency_contact_name', label: 'Contact 1 Name' },
    { key: 'emergency_contact_phone', label: 'Contact 1 Phone' },
    { key: 'shift', label: 'Shift', value: (h) => `${h.shift_name || 'General Day Shift'} (${h.shift_start_time || '09:30'} - ${h.shift_end_time || '18:30'})` }
  ];


  // Filtered & sorted hire list
  const filteredHires = useMemo(() => {
    let list = [...hires];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(h => 
        h.name?.toLowerCase().includes(q) ||
        h.email?.toLowerCase().includes(q) ||
        h.employee_code?.toLowerCase().includes(q) ||
        h.role?.toLowerCase().includes(q)
      );
    }
    if (statusFilter !== 'ALL') {
      list = list.filter(h => {
        const p = calculateProgress(h);
        if (statusFilter === 'COMPLETED') return p === 100;
        if (statusFilter === 'IN_PROGRESS') return p > 0 && p < 100;
        if (statusFilter === 'PENDING') return p === 0;
        return true;
      });
    }
    if (dateFrom) {
      list = list.filter(h => !h.joining_date || h.joining_date >= dateFrom);
    }
    if (dateTo) {
      list = list.filter(h => !h.joining_date || h.joining_date <= dateTo);
    }
    list.sort((a, b) => {
      let vA = a[sortField] || '';
      let vB = b[sortField] || '';
      if (sortField === 'progress') {
        vA = calculateProgress(a);
        vB = calculateProgress(b);
      }
      if (vA < vB) return sortOrder === 'asc' ? -1 : 1;
      if (vA > vB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [hires, searchQuery, statusFilter, dateFrom, dateTo, sortField, sortOrder]);

  return (
    <div className="mgmt-page">
      {/* ── Page Header ── */}
      <div className="mgmt-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button 
            type="button" 
            onClick={() => navigate(-1)}
            style={{ 
              display: 'inline-flex', 
              alignItems: 'center', 
              gap: '6px', 
              padding: '6px 12px', 
              fontSize: '13px', 
              borderRadius: '6px', 
              border: '1px solid var(--line-cbd5e1)', 
              background: 'var(--bg-ffffff)', 
              cursor: 'pointer', 
              color: 'var(--ink-334155)', 
              fontWeight: 500 
            }}
            title="Go Back"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700 }}>Onboarding & IT Setup</h1>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted, var(--ink-64748b))', fontSize: '14px' }}>
              Automate workflows across HR, IT, and Provisioning for newly joined employees.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <ExportMenu
            title="Onboarding"
            fileName={`onboarding_employees_${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}`}
            columns={exportColumns}
            rows={filteredHires}
          />
          <button 
            type="button"
            className="btn btn-primary"
            onClick={() => setIsModalOpen(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Plus size={16} /> New Onboarding
          </button>
        </div>
      </div>

      {/* ── Filters & Search Toolbar ── */}
      <div style={{
        background: 'var(--bg-ffffff)',
        padding: '12px 16px',
        borderRadius: '10px',
        border: '1px solid var(--line-e2e8f0)',
        marginBottom: '16px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '12px',
        alignItems: 'center'
      }}>
        {/* Search */}
        <div style={{ position: 'relative', flex: '1 1 200px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by employee, email, code or role..."
            style={{ width: '100%', padding: '7px 10px 7px 32px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
          />
        </div>

        {/* Status Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Filter size={14} color="#64748b" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', background: 'var(--bg-ffffff)' }}
          >
            <option value="ALL">All ({hires.length})</option>
            <option value="COMPLETED">Completed ({hires.filter(h => calculateProgress(h) === 100).length})</option>
            <option value="IN_PROGRESS">In progress ({hires.filter(h => { const p = calculateProgress(h); return p > 0 && p < 100; }).length})</option>
            <option value="PENDING">Not started ({hires.filter(h => calculateProgress(h) === 0).length})</option>
          </select>
        </div>

        {/* Date Range */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--ink-64748b)' }}>
          <span>Joining:</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px' }}
            title="From Joining Date"
          />
          <span>to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px' }}
            title="To Joining Date"
          />
        </div>

        {/* Sort Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <select
            value={sortField}
            onChange={(e) => setSortField(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', background: 'var(--bg-ffffff)' }}
          >
            <option value="name">Sort by Name</option>
            <option value="progress">Sort by Progress</option>
            <option value="joining_date">Sort by Joining Date</option>
            <option value="role">Sort by Designation</option>
          </select>
          <button
            type="button"
            onClick={() => setSortOrder(o => o === 'asc' ? 'desc' : 'asc')}
            title={`Toggle order: current ${sortOrder}`}
            style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', background: 'var(--bg-ffffff)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
          >
            {sortOrder === 'asc' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {/* ── Alert Notification ── */}
      {actionAlert && (
        <div style={{
          padding: '12px 16px',
          borderRadius: '8px',
          marginBottom: '18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: actionAlert.type === 'success' ? 'var(--bg-f0fdf4)' : actionAlert.type === 'warning' ? 'var(--bg-fffbeb)' : 'var(--bg-fef2f2)',
          border: `1px solid ${actionAlert.type === 'success' ? 'var(--line-bbf7d0)' : actionAlert.type === 'warning' ? 'var(--line-fef08a)' : 'var(--line-fecaca)'}`,
          color: actionAlert.type === 'success' ? 'var(--ink-166534)' : actionAlert.type === 'warning' ? 'var(--ink-854d0e)' : 'var(--ink-991b1b)',
          fontSize: '13px'
        }}>
          <div>
            <strong>{actionAlert.type === 'success' ? 'Success: ' : actionAlert.type === 'warning' ? 'Notice: ' : 'Error: '}</strong>
            {actionAlert.text}
          </div>
          <button 
            type="button" 
            onClick={() => setActionAlert(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ── Loading / Empty / Content ── */}
      {loading ? (
        <div style={{ padding: '60px', textAlign: 'center', background: 'var(--bg-ffffff)', borderRadius: '8px', border: '1px solid var(--line-e2e8f0)' }}>
          <p style={{ color: 'var(--ink-64748b)' }}>Loading onboarding pipeline...</p>
        </div>
      ) : hires.length === 0 ? (
        <div style={{
          padding: '60px 20px',
          textAlign: 'center',
          background: 'var(--bg-ffffff)',
          borderRadius: '12px',
          border: '1px dashed var(--border-color, var(--line-cbd5e1))',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '14px'
        }}>
          <div style={{
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            backgroundColor: 'var(--bg-eff6ff)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--ink-2563eb)'
          }}>
            <Users size={28} />
          </div>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>No Employees in Onboarding Pipeline</h3>
          <p style={{ margin: 0, color: 'var(--text-muted, var(--ink-64748b))', maxWidth: '420px', fontSize: '14px' }}>
            Your organization currently has 0 active onboardings. Click below to onboard your first team member with an automated HR and IT checklist.
          </p>
          <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
            <button 
              type="button" 
              className="btn btn-primary"
              onClick={() => setIsModalOpen(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Plus size={16} /> + Onboard New Employee
            </button>
            <button 
              type="button" 
              className="btn btn-secondary"
              onClick={() => navigate('/app/employees/new')}
            >
              Open Full Registration
            </button>
          </div>
        </div>
      ) : (
        <div className="onboarding-grid">
          {/* ── Left Sidebar: Hire List ── */}
          <div className="hire-list">
            <div style={{ padding: '12px 16px', background: 'var(--bg-f8fafc)', borderBottom: '1px solid var(--line-e2e8f0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-475569)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Onboardees ({filteredHires.length} of {hires.length})
              </span>
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                style={{ background: 'none', border: 'none', color: 'var(--ink-2563eb)', cursor: 'pointer', fontSize: '12px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}
              >
                <Plus size={13} /> Add
              </button>
            </div>
            {filteredHires.length === 0 ? (
              <div style={{ padding: '24px 16px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
                No employees match your search/filter criteria.
              </div>
            ) : filteredHires.map(hire => {
              const progress = calculateProgress(hire);
              const isActive = activeId === hire.id;
              return (
                <div 
                  key={hire.id} 
                  className={`hire-item ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveId(hire.id)}
                  style={{ position: 'relative' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <h4 style={{ margin: '0 0 3px 0', fontSize: '14px', fontWeight: 600 }}>{hire.name}</h4>
                    <span style={{ 
                      fontSize: '11px', 
                      fontWeight: 600, 
                      color: progress === 100 ? 'var(--ink-166534)' : 'var(--ink-2563eb)',
                      backgroundColor: progress === 100 ? 'var(--bg-dcfce7)' : 'var(--bg-eff6ff)',
                      padding: '2px 6px',
                      borderRadius: '10px'
                    }}>
                      {progress}%
                    </span>
                  </div>
                  <p style={{ margin: '0 0 8px 0', fontSize: '12px', color: 'var(--ink-64748b)' }}>
                    {hire.role} • {hire.department}
                  </p>
                  <div className="progress-bar-bg" style={{ height: '5px', backgroundColor: 'var(--bg-e2e8f0)', borderRadius: '4px', overflow: 'hidden' }}>
                    <div 
                      className="progress-bar-fill" 
                      style={{ 
                        width: `${progress}%`, 
                        backgroundColor: progress === 100 ? '#10b981' : '#3b82f6',
                        height: '100%',
                        transition: 'width 0.3s ease'
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* ── Right Panel: Active Hire Onboarding Details ── */}
          {activeHire ? (
            <div className="onboarding-details" style={{ backgroundColor: 'var(--bg-ffffff)', borderRadius: '8px', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--line-e2e8f0)', paddingBottom: '18px', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 700 }}>{activeHire.name}'s Onboarding Plan</h2>
                    <span style={{ fontSize: '12px', padding: '2px 8px', borderRadius: '12px', backgroundColor: 'var(--bg-eff6ff)', color: 'var(--ink-1d4ed8)', fontWeight: 600 }}>
                      {activeHire.employee_code}
                    </span>
                  </div>
                  <p style={{ margin: '4px 0 0', color: 'var(--ink-64748b)', fontSize: '13px' }}>
                    {activeHire.role} • {activeHire.department} • Official Email: <strong>{activeHire.email}</strong> • Joined: {formatDay(activeHire.start_date, activeHire.start_date)}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => navigate(`/app/employees/${activeHire.id}`)}
                    style={{ fontSize: '12px', padding: '5px 10px' }}
                  >
                    View Profile
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleDeleteHire(activeHire)}
                    disabled={deletingId === activeHire.id}
                    title="Delete employee permanently"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '12px',
                      padding: '5px 10px',
                      color: 'var(--ink-dc2626)',
                      borderColor: 'var(--line-fecaca)',
                      backgroundColor: 'var(--bg-fef2f2)'
                    }}
                  >
                    <Trash2 size={13} color="#dc2626" />
                    <span>{deletingId === activeHire.id ? 'Deleting...' : 'Delete Employee'}</span>
                  </button>
                </div>
              </div>

              {/* Progress Summary Banner */}
              <div style={{
                background: 'var(--bg-f8fafc)',
                border: '1px solid var(--line-e2e8f0)',
                borderRadius: '8px',
                padding: '14px 18px',
                marginBottom: '24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px'
              }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-1e293b)' }}>
                    Overall Readiness: {calculateProgress(activeHire)}% Completed
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-64748b)' }}>
                    {calculateProgress(activeHire) === 100 
                      ? 'All HR requirements and IT setups have been verified!' 
                      : 'Pending tasks must be completed before the end of the first week.'}
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleSendWelcomeEmail(activeHire)}
                  disabled={resendingId === activeHire.id}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
                >
                  <Mail size={14} />
                  <span>{resendingId === activeHire.id ? 'Sending...' : 'Send Welcome Email'}</span>
                </button>
              </div>

              {/* Task Group 1: HR Requirements */}
              <div className="task-group" style={{ marginBottom: '24px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '12px' }}>
                  <ShieldCheck size={16} color="#059669" />
                  <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--ink-334155)' }}>
                    HR & Compliance Requirements
                  </h3>
                </div>
                {HR_TASKS.map((task, i) => (
                  <div key={i} className="task-item">
                    <input 
                      type="checkbox" 
                      id={`hr-${i}`} 
                      checked={!!activeHire.tasks?.hr?.[i]} 
                      onChange={() => toggleTask('hr', i)} 
                    />
                    <label htmlFor={`hr-${i}`} className={activeHire.tasks?.hr?.[i] ? 'done' : ''}>
                      {task}
                    </label>
                  </div>
                ))}
              </div>

              {/* Task Group 2: IT & Provisioning */}
              <div className="task-group">
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '12px' }}>
                  <Laptop size={16} color="#2563eb" />
                  <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--ink-334155)' }}>
                    IT, Accounts & Hardware Provisioning
                  </h3>
                </div>
                {IT_TASKS.map((task, i) => (
                  <div key={i} className="task-item">
                    <input 
                      type="checkbox" 
                      id={`it-${i}`} 
                      checked={!!activeHire.tasks?.it?.[i]} 
                      onChange={() => toggleTask('it', i)} 
                    />
                    <label htmlFor={`it-${i}`} className={activeHire.tasks?.it?.[i] ? 'done' : ''}>
                      {task}
                    </label>
                  </div>
                ))}
              </div>

              {/* Task Group 3: Document Upload & HR Verification Checklist */}
              <div className="task-group" style={{ marginTop: '24px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <ShieldCheck size={16} color="#7c3aed" />
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--ink-334155)' }}>
                      Document Upload & HR Verification Checklist
                    </h3>
                  </div>
                  <span style={{ fontSize: '12px', color: 'var(--ink-64748b)' }}>HR Review & Approval</span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {VERIFICATION_DOCUMENTS.map((doc) => {
                    const status = activeHire.docVerif?.[doc.id] || 'pending';
                    const isApproved = status === 'approved';
                    const isRevision = status === 'revision_requested';

                    return (
                      <div 
                        key={doc.id} 
                        style={{ 
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'space-between', 
                          padding: '10px 14px', 
                          borderRadius: '8px', 
                          border: isApproved ? '1px solid var(--line-bbf7d0)' : isRevision ? '1px solid var(--line-fecdd3)' : '1px solid var(--line-e2e8f0)',
                          backgroundColor: isApproved ? 'var(--bg-f0fdf4)' : isRevision ? 'var(--bg-fff1f2)' : 'var(--bg-f8fafc)',
                          transition: 'all 0.2s'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span style={{ fontSize: '16px' }}>
                            {isApproved ? '✅' : isRevision ? '⚠️' : '📄'}
                          </span>
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-1e293b)' }}>
                              {doc.label}
                            </div>
                            <div style={{ fontSize: '11px', color: isApproved ? 'var(--ink-16a34a)' : isRevision ? 'var(--ink-e11d48)' : 'var(--ink-64748b)' }}>
                              {isApproved ? 'Verified & Approved' : isRevision ? 'Revision Requested from Employee' : 'Pending Review'}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => setDocStatus(doc.id, 'approved')}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              border: 'none',
                              fontSize: '11.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              backgroundColor: isApproved ? '#16a34a' : 'var(--bg-e2e8f0)',
                              color: isApproved ? '#ffffff' : 'var(--ink-334155)'
                            }}
                          >
                            {isApproved ? '✓ Approved' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDocStatus(doc.id, 'revision_requested')}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              border: 'none',
                              fontSize: '11.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              backgroundColor: isRevision ? '#e11d48' : 'var(--bg-f1f5f9)',
                              color: isRevision ? '#ffffff' : 'var(--ink-64748b)'
                            }}
                          >
                            {isRevision ? 'Revision Pending' : 'Request Revision'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

            </div>
          ) : (
            <div style={{ padding: '40px', textAlign: 'center', background: 'var(--bg-ffffff)', borderRadius: '8px' }}>
              <p style={{ color: 'var(--ink-64748b)' }}>Select an employee from the left to view their onboarding checklist.</p>
            </div>
          )}
        </div>
      )}

      {/* ── New Onboarding Modal ── */}
      {isModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(3px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-ffffff)',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '520px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
            overflow: 'hidden'
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--line-e2e8f0)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Onboard New Employee</h3>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--ink-64748b)' }}>
                  Register a real team member and set up their HR and IT onboarding plan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-64748b)' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleQuickOnboard} style={{ padding: '20px', maxHeight: '75vh', overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                    First Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.first_name}
                    onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                    placeholder="e.g. Rahul"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={formData.last_name}
                    onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                    placeholder="e.g. Verma"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                    Official Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="employee@jattamkommerce.com"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                    Mobile Number (10 digits)
                  </label>
                  <input
                    type="tel"
                    maxLength={10}
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="e.g. 9876543210"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                  Temporary password <span style={{ fontWeight: 400, color: 'var(--ink-64748b)' }}>(optional — leave blank to auto-generate)</span>
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  value={formData.temporary_password}
                  onChange={(e) => setFormData({ ...formData, temporary_password: e.target.value })}
                  placeholder="At least 6 characters"
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                    Designation / Role
                  </label>
                  <input
                    type="text"
                    value={formData.designation_name}
                    onChange={(e) => setFormData({ ...formData, designation_name: e.target.value })}
                    placeholder="e.g. Operations Executive"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                    Department
                  </label>
                  <input
                    type="text"
                    value={formData.department_name}
                    onChange={(e) => setFormData({ ...formData, department_name: e.target.value })}
                    placeholder="e.g. E-Commerce"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--ink-334155)' }}>
                  Joining Date
                </label>
                <input
                  type="date"
                  value={formData.joining_date}
                  onChange={(e) => setFormData({ ...formData, joining_date: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>

              {/* ── Emergency Contact 1 ── */}
              <div style={{ borderTop: '1px solid var(--line-e2e8f0)', paddingTop: '12px', marginBottom: '14px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-0f172a)', marginBottom: '8px' }}>
                  Emergency Contact 1
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>Name</label>
                    <input
                      type="text"
                      value={formData.emergency_contact_name}
                      onChange={(e) => setFormData({ ...formData, emergency_contact_name: e.target.value })}
                      placeholder="Full Name"
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>10-digit Phone</label>
                    <input
                      type="tel"
                      maxLength={10}
                      value={formData.emergency_contact_phone}
                      onChange={(e) => setFormData({ ...formData, emergency_contact_phone: e.target.value })}
                      placeholder="9876543210"
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>Relationship</label>
                    <select
                      value={formData.emergency_contact_relationship}
                      onChange={(e) => setFormData({ ...formData, emergency_contact_relationship: e.target.value })}
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    >
                      <option value="Parent">Parent</option>
                      <option value="Spouse">Spouse</option>
                      <option value="Sibling">Sibling</option>
                      <option value="Child">Child</option>
                      <option value="Friend">Friend</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* ── Emergency Contact 2 ── */}
              <div style={{ borderTop: '1px solid var(--line-e2e8f0)', paddingTop: '12px', marginBottom: '14px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-0f172a)', marginBottom: '8px' }}>
                  Emergency Contact 2
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>Name</label>
                    <input
                      type="text"
                      value={formData.emergency_contact_2_name}
                      onChange={(e) => setFormData({ ...formData, emergency_contact_2_name: e.target.value })}
                      placeholder="Full Name"
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>10-digit Phone</label>
                    <input
                      type="tel"
                      maxLength={10}
                      value={formData.emergency_contact_2_phone}
                      onChange={(e) => setFormData({ ...formData, emergency_contact_2_phone: e.target.value })}
                      placeholder="9876543210"
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>Relationship</label>
                    <select
                      value={formData.emergency_contact_2_relationship}
                      onChange={(e) => setFormData({ ...formData, emergency_contact_2_relationship: e.target.value })}
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    >
                      <option value="Spouse">Spouse</option>
                      <option value="Parent">Parent</option>
                      <option value="Sibling">Sibling</option>
                      <option value="Child">Child</option>
                      <option value="Friend">Friend</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* ── Shift Timings Configuration ── */}
              <div style={{ borderTop: '1px solid var(--line-e2e8f0)', paddingTop: '12px', marginBottom: '18px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-0f172a)', marginBottom: '8px' }}>
                  Shift Timing Configuration
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>Shift Name</label>
                    <input
                      type="text"
                      value={formData.shift_name}
                      onChange={(e) => setFormData({ ...formData, shift_name: e.target.value })}
                      placeholder="General Day Shift"
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>Start Time</label>
                    <input
                      type="time"
                      value={formData.shift_start_time}
                      onChange={(e) => setFormData({ ...formData, shift_start_time: e.target.value })}
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--ink-64748b)', marginBottom: '3px' }}>End Time</label>
                    <input
                      type="time"
                      value={formData.shift_end_time}
                      onChange={(e) => setFormData({ ...formData, shift_end_time: e.target.value })}
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', fontSize: '12px', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              </div>

              {/* Modal Actions */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '14px', borderTop: '1px solid var(--line-e2e8f0)' }}>
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    navigate('/app/employees/new');
                  }}
                  style={{ background: 'none', border: 'none', color: 'var(--ink-2563eb)', cursor: 'pointer', fontSize: '13px', fontWeight: 500 }}
                >
                  Need full form? Click here
                </button>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setIsModalOpen(false)}
                    disabled={submitting}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={submitting}
                  >
                    {submitting ? 'Creating...' : 'Create & Onboard'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

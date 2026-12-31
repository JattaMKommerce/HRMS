import api from './api';

export const payrollApi = {
  getSalaries: () => api.get('/payroll/salaries'),
  updateSalary: (data) => api.post('/payroll/salaries', data),
  
  getRuns: () => api.get('/payroll/runs'),
  previewRun: (month, year) => api.get('/payroll/preview', { params: { month, year } }),
  processRun: (data) => api.post('/payroll/process', data),
  
  getPayslips: (params) => api.get('/payroll/payslips', { params }),
  setPayslipStatus: (id, status) => api.patch(`/payroll/payslips/${id}/status`, { status }),
  markRunPaid: (id) => api.post(`/payroll/runs/${id}/paid`),
  getOverview: (month, year) => api.get('/payroll/overview', { params: { month, year } }),

  getAdjustments: (type) => api.get('/payroll/adjustments', { params: { type: type || undefined } }),
  createAdjustment: (data) => api.post('/payroll/adjustments', data),
  updateAdjustment: (id, data) => api.put(`/payroll/adjustments/${id}`, data),
  reviewAdjustment: (id, status) => api.patch(`/payroll/adjustments/${id}/review`, { status }),
  deleteAdjustment: (id) => api.delete(`/payroll/adjustments/${id}`)
};

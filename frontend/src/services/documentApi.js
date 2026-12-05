import api from './api';

export const documentApi = {
  getChecklist: () => api.get('/documents/checklist'),
  remind: (employeeId) => api.post(`/documents/remind/${employeeId}`),
  upload: (employeeId, documentType, file, title) => {
    const fd = new FormData();
    fd.append('document', file);
    fd.append('employee_id', employeeId);
    fd.append('document_type', documentType);
    if (title) fd.append('title', title);
    return api.post('/documents', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
};

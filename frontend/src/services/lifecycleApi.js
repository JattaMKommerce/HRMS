import api from './api';

export const lifecycleApi = {
  people: () => api.get('/lifecycle/people'),
  actions: () => api.get('/lifecycle/actions'),
  createAction: (data) => api.post('/lifecycle/actions', data),
  decideAction: (id, status, note) => api.patch(`/lifecycle/actions/${id}`, { status, note }),
  cases: () => api.get('/lifecycle/relations'),
  createCase: (data) => api.post('/lifecycle/relations', data),
  updateCase: (id, data) => api.patch(`/lifecycle/relations/${id}`, data),
  settlements: () => api.get('/lifecycle/settlements'),
  suggest: (employeeId, lastDay) => api.get(`/lifecycle/settlements/suggest/${employeeId}`, { params: { last_day: lastDay || undefined } }),
  createSettlement: (data) => api.post('/lifecycle/settlements', data),
  editSettlement: (id, data) => api.put(`/lifecycle/settlements/${id}`, data),
  moveSettlement: (id, status) => api.patch(`/lifecycle/settlements/${id}`, { status })
};

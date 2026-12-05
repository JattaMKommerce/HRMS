import api from './api';

export const performanceApi = {
  getStats: () => api.get('/performance/stats'),

  // Cycles
  getCycles: () => api.get('/performance/cycles'),
  createCycle: (data) => api.post('/performance/cycles', data),
  updateCycle: (id, data) => api.put(`/performance/cycles/${id}`, data),

  // Goals
  getGoals: (params) => api.get('/performance/goals', { params }),
  createGoal: (data) => api.post('/performance/goals', data),
  updateGoal: (id, data) => api.put(`/performance/goals/${id}`, data),

  // Reviews
  getReviews: (params) => api.get('/performance/reviews', { params }),
  createReview: (data) => api.post('/performance/reviews', data),
  submitReview: (id, data) => api.patch(`/performance/reviews/${id}/submit`, data),

  // Performance improvement plans
  getPips: () => api.get('/performance/pips'),
  createPip: (data) => api.post('/performance/pips', data),
  closePip: (id, data) => api.post(`/performance/pips/${id}/close`, data),

  // Employee portal
  getMine: () => api.get('/performance/my'),
  acknowledgeMine: (id, comment) => api.post(`/performance/my/reviews/${id}/acknowledge`, { comment }),
};

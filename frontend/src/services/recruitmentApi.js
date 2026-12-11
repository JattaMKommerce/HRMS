import api from './api';

export const recruitmentApi = {
  // Job Openings
  getJobs: (params) => api.get('/recruitment/jobs', { params }),
  createJob: (data) => api.post('/recruitment/jobs', data),
  updateJob: (id, data) => api.put(`/recruitment/jobs/${id}`, data),
  deleteJob: (id) => api.delete(`/recruitment/jobs/${id}`),

  // Candidates
  getCandidates: (params) => api.get('/recruitment/candidates', { params }),
  createCandidate: (data) => api.post('/recruitment/candidates', data),
  updateCandidate: (id, data) => api.put(`/recruitment/candidates/${id}`, data),
  updateStage: (id, stage, notes) => api.patch(`/recruitment/candidates/${id}/stage`, { stage, notes }),
  deleteCandidate: (id) => api.delete(`/recruitment/candidates/${id}`),
  getCandidateHistory: (id) => api.get(`/recruitment/candidates/${id}/history`),

  // Interviews
  getInterviews: (params) => api.get('/recruitment/interviews', { params }),
  scheduleInterview: (data) => api.post('/recruitment/interviews', data),
  updateInterview: (id, data) => api.patch(`/recruitment/interviews/${id}`, data),

  // Decisions (rating + reason + how the candidate was told)
  mailStatus: (fresh) => api.get('/recruitment/mail-status', { params: fresh ? { fresh: 1 } : {} }),
  previewDecision: (id, data) => api.post(`/recruitment/candidates/${id}/decision/preview`, data),
  decide: (id, data) => api.post(`/recruitment/candidates/${id}/decision`, data),
  timeline: (id) => api.get(`/recruitment/candidates/${id}/timeline`),

  // Job posts
  draftJob: (data) => api.post('/recruitment/jobs/ai-draft', data),
  postings: (jobId) => api.get(`/recruitment/jobs/${jobId}/postings`),
  markPosted: (jobId, data) => api.post(`/recruitment/jobs/${jobId}/postings`, data),
  unmarkPosted: (jobId, platform) => api.delete(`/recruitment/jobs/${jobId}/postings/${platform}`),

  // Stats
  getStats: () => api.get('/recruitment/stats'),
};

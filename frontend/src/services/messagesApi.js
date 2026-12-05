import api from './api';

export const messagesApi = {
  inbox: () => api.get('/messages'),
  unread: () => api.get('/messages/unread'),
  people: (search = '') => api.get('/messages/people', { params: { search } }),
  conversation: (userId, after = 0) => api.get(`/messages/with/${userId}`, { params: after ? { after } : {} }),
  send: (userId, body) => api.post(`/messages/with/${userId}`, { body }),
  group: (after = 0) => api.get('/messages/group', { params: after ? { after } : {} }),
  sendGroup: (body) => api.post('/messages/group', { body }),
};

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code || 'API_ERROR';
  }
}

async function request(url, options = {}) {
  const init = {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(options.headers || {}),
    },
    ...options,
  };
  const res = await fetch(url, init);
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const errObj = data?.error || {};
    throw new ApiError(
      errObj.message || `HTTP ${res.status}`,
      res.status,
      errObj.code || 'HTTP_ERROR',
    );
  }
  return data;
}

export const api = {
  getHealth() {
    return request('/api/health');
  },
  getHabits(date, includeArchived = false) {
    const q = new URLSearchParams({
      date,
      includeArchived: includeArchived ? '1' : '0',
    });
    return request(`/api/habits?${q.toString()}`);
  },
  createHabit(payload) {
    return request('/api/habits', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateHabit(id, payload) {
    return request(`/api/habits/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  reorderHabits(orderedIds) {
    return request('/api/habits/reorder', {
      method: 'PATCH',
      body: JSON.stringify({ orderedIds }),
    });
  },
  archiveHabit(id, archived) {
    return request(`/api/habits/${encodeURIComponent(id)}/archive`, {
      method: 'POST',
      body: JSON.stringify({ archived }),
    });
  },
  deleteHabit(id) {
    return request(`/api/habits/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  getHabitDetail(id, month, refDate) {
    const q = new URLSearchParams({ month, refDate });
    return request(`/api/habits/${encodeURIComponent(id)}/detail?${q.toString()}`);
  },
  checkinHabit(id, payload) {
    return request(`/api/habits/${encodeURIComponent(id)}/checkin`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateHabitLog(id, date, payload) {
    return request(`/api/habits/${encodeURIComponent(id)}/logs/${encodeURIComponent(date)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  getInsights({ range = '30d', habitId = 'all', refDate }) {
    const q = new URLSearchParams({ range, habitId, refDate });
    return request(`/api/insights?${q.toString()}`);
  },
  getSettings() {
    return request('/api/settings');
  },
  updateSettings(payload) {
    return request('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  importJson(mode, data) {
    return request('/api/import/json', {
      method: 'POST',
      body: JSON.stringify({ mode, data }),
    });
  },
  exportJsonUrl() {
    return '/api/export/json';
  },
  exportCsvUrl() {
    return '/api/export/csv';
  },
  subscribeEvents(onDataChanged) {
    if (typeof EventSource === 'undefined') return null;
    const es = new EventSource('/api/events');
    es.addEventListener('data_changed', (ev) => {
      let detail = null;
      try {
        detail = ev.data ? JSON.parse(ev.data) : null;
      } catch {
        detail = null;
      }
      onDataChanged(detail);
    });
    return es;
  },
};

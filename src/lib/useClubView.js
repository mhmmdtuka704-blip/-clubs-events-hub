import { useEffect, useState } from 'react';
import { apiRequest } from './api.js';

async function readView(clubId, signal) {
  if (clubId) {
    const id = encodeURIComponent(clubId);
    const [club, events] = await Promise.all([
      apiRequest('/clubs/' + id, { signal }),
      apiRequest('/events?club=' + id, { signal }),
    ]);
    return { club, events: events.items };
  }
  const [clubs, events, weekly] = await Promise.all([
    apiRequest('/clubs', { signal }),
    apiRequest('/events', { signal }),
    apiRequest('/events?period=week', { signal }),
  ]);
  return { clubs: clubs.items, events: events.items, weekly: weekly.items };
}

export function useClubView(clubId = null) {
  const [state, setState] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let controller;
    async function load() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const data = await readView(clubId, signal);
        if (!signal.aborted) setState({ clubId, data });
      } catch (error) {
        if (!signal.aborted)
          setState((previous) => ({
            clubId,
            error,
            data: previous?.clubId === clubId ? previous.data : undefined,
          }));
      }
    }
    load();
    // Refresh campus-week membership and upcoming counts on long-lived tabs.
    const timer = setInterval(load, 60000);
    window.addEventListener('focus', load);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [clubId, revision]);
  const current = state?.clubId === clubId ? state : null;
  return {
    data: current?.data,
    error: current?.error,
    reload: () => setRevision((value) => value + 1),
  };
}

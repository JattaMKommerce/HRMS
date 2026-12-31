import { useEffect, useState } from 'react';
import { lifecycleApi } from '../../services/lifecycleApi';

/** Employees, departments and designations of the company, for the forms on these screens. */
export function usePeople() {
  const [people, setPeople] = useState({ employees: [], departments: [], designations: [] });
  useEffect(() => { lifecycleApi.people().then(r => setPeople(r.data.data)).catch(() => {}); }, []);
  return people;
}

/** Today in India, YYYY-MM-DD. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The current month in India: { month: 'December', year: 2026 }. */
export const thisMonth = () => {
  const [year, month] = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-').map(Number);
  return { month: MONTHS[month - 1], year };
};

/** Years to offer in a payroll year list: from 2024 to next year. */
export const payrollYears = () => Array.from({ length: thisMonth().year + 2 - 2024 }, (_, i) => 2024 + i);

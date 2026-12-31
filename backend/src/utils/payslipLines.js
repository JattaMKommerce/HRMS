/** The lines printed on a payslip, worked out only from what payroll saved, so they always add up. */
const num = (v) => Number(v) || 0;
const round = (v) => Math.round(v * 100) / 100;

function payslipLines(payslip) {
  let b = payslip.breakdown;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  b = b || {};
  const adjustments = Array.isArray(b.adjustments) ? b.adjustments : [];
  const extra = adjustments.filter(a => a.kind === 'earning');
  const salary = round(num(payslip.gross_pay) - extra.reduce((s, a) => s + num(a.amount), 0));
  const basic = Math.min(num(b.basic), salary);
  const hra = Math.min(num(b.hra), round(salary - basic));
  const earnings = [
    ['Basic salary', basic], ['House rent allowance', hra], ['Other allowances', round(salary - basic - hra)],
    ...extra.map(a => [a.type, num(a.amount)])
  ];
  const deductions = [
    ['Loss of pay', num(b.lop)], ['Provident fund (PF)', num(b.pf)], ...adjustments.filter(a => a.kind === 'deduction').map(a => [a.type, num(a.amount)])
  ];
  const rest = round(num(payslip.deductions) - deductions.reduce((s, d) => s + d[1], 0));
  if (rest > 0) deductions.push(['Other deductions', rest]);
  const show = (rows) => rows.filter(r => r[1] > 0).map(([label, amount]) => ({ label, amount }));
  return { earnings: show(earnings), deductions: show(deductions) };
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const words = (n) => {
  if (n >= 1e7) return `${words(Math.floor(n / 1e7))} Crore ${words(n % 1e7)}`.trim();
  if (n >= 1e5) return `${words(Math.floor(n / 1e5))} Lakh ${words(n % 1e5)}`.trim();
  if (n >= 1000) return `${words(Math.floor(n / 1000))} Thousand ${words(n % 1000)}`.trim();
  if (n >= 100) return `${ONES[Math.floor(n / 100)]} Hundred ${words(n % 100)}`.trim();
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
};

/** "Rupees Forty Five Thousand Two Hundred Only" */
function amountInWords(value) {
  const total = Math.round(num(value) * 100);
  const paise = total % 100;
  return `Rupees ${words(Math.floor(total / 100)) || 'Zero'}${paise ? ` and ${words(paise)} Paise` : ''} Only`;
}

module.exports = { payslipLines, amountInWords };

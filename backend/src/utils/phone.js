/** Digits only, with India's 91 added to bare 10-digit numbers. '' when not a phone number. */
function normalizeMobile(raw) {
  if (!raw) return '';
  const s = String(raw).split('@')[0].split(':')[0];
  let digits = s.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
}

module.exports = { normalizeMobile };

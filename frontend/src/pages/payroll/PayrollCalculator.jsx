import React, { useState } from 'react';
import { Calculator } from 'lucide-react';

const KEYS = ['7', '8', '9', '×', '4', '5', '6', '-', '1', '2', '3', '+'];
const work = (a, op, b) => (op === '+' ? a + b : op === '-' ? a - b : op === '×' ? a * b : b === 0 ? NaN : a / b);

export default function PayrollCalculator() {
  const [open, setOpen] = useState(false);
  const [calc, setCalc] = useState({ shown: '0', memory: null, op: null, fresh: true });
  const press = (key) => setCalc(c => {
    const value = parseFloat(c.shown) || 0;
    if (key === 'AC') return { shown: '0', memory: null, op: null, fresh: true };
    if (key === '+/-') return { ...c, shown: String(-value) };
    if (key === '%') return { ...c, shown: String(value / 100) };
    if (/^[\d.]$/.test(key)) {
      if (c.fresh || (c.shown === '0' && key !== '.')) return { ...c, shown: key === '.' ? '0.' : key, fresh: false };
      return key === '.' && c.shown.includes('.') ? c : { ...c, shown: c.shown + key };
    }
    const result = c.op && !c.fresh ? work(c.memory, c.op, value) : value;
    if (Number.isNaN(result)) return { shown: 'Error', memory: null, op: null, fresh: true };
    const tidy = Math.round(result * 1e8) / 1e8;
    return { shown: String(tidy), memory: key === '=' ? null : tidy, op: key === '=' ? null : key, fresh: true };
  });
  const button = (key, tone = '') => <button key={key} type="button" className={`mac-calc-btn ${tone}`} onClick={() => press(key)}>{key}</button>;
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="rec-btn" aria-expanded={open} onClick={() => setOpen(o => !o)}><Calculator size={16} /> Calculator</button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 1099 }} onClick={() => setOpen(false)} />
          <div className="mac-calculator">
            <div className="mac-calc-display">{calc.shown.length > 11 ? Number(calc.shown).toExponential(5) : calc.shown}</div>
            <div className="mac-calc-grid">
              {['AC', '+/-', '%'].map(k => button(k, 'light'))}{button('÷', 'orange')}
              {KEYS.map(k => button(k, /\d/.test(k) ? '' : 'orange'))}
              {button('0', 'zero')}{button('.')}{button('=', 'orange')}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

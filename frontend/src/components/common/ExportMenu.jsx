import React, { useEffect, useRef, useState } from 'react';
import { Download, ChevronDown, FileSpreadsheet, FileText, Image as ImageIcon, Table, Loader2 } from 'lucide-react';
import { EXPORT_FORMATS, exportRows } from '../../utils/exporter';

const ICONS = { xlsx: FileSpreadsheet, csv: Table, pdf: FileText, jpg: ImageIcon };

/**
 * "Download" button with Excel / CSV / PDF / JPG.
 * Pass rows + columns, or getData() returning { rows, columns? } (for example to fetch every page first).
 */
export default function ExportMenu({
  title, subtitle, fileName, columns, rows, getData, onDone, onError,
  label = 'Download', compact = false, style
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const run = async (format) => {
    setOpen(false);
    setBusy(format);
    try {
      const data = getData ? await getData() : {};
      const name = await exportRows({
        format, title, subtitle, fileName,
        columns: data.columns || columns,
        rows: data.rows || rows || []
      });
      onDone?.(`Downloaded ${name}`);
    } catch (err) {
      const msg = err.message || 'Download failed';
      if (onError) onError(msg);
      else window.alert(msg);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block', ...style }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        disabled={Boolean(busy)}
        aria-haspopup="menu"
        aria-expanded={open}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, padding: compact ? '7px 11px' : '9px 14px',
          border: '1px solid var(--line-cbd5e1)', borderRadius: 8, background: 'var(--bg-ffffff)', color: 'var(--ink-0f172a)',
          fontSize: 13, fontWeight: 600, cursor: busy ? 'wait' : 'pointer', whiteSpace: 'nowrap'
        }}
      >
        {busy ? <Loader2 size={14} className="export-spin" /> : <Download size={14} />}
        {busy ? 'Preparing…' : label}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div role="menu" style={{
          position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 1000, minWidth: 180,
          background: 'var(--bg-ffffff)', border: '1px solid var(--line-e2e8f0)', borderRadius: 10, padding: 6,
          boxShadow: '0 10px 30px rgba(15, 23, 42, 0.15)'
        }}>
          {EXPORT_FORMATS.map(f => {
            const Icon = ICONS[f.id];
            return (
              <button
                key={f.id}
                role="menuitem"
                type="button"
                className="export-menu-item"
                onClick={() => run(f.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 10px', border: 0,
                  borderRadius: 7, background: 'transparent', color: 'var(--ink-0f172a)', fontSize: 13.5, cursor: 'pointer', textAlign: 'left'
                }}
              >
                <Icon size={15} color="#475569" /> {f.label}
              </button>
            );
          })}
        </div>
      )}
      <style>{`.export-menu-item:hover{background:#f1f5f9 !important}.export-spin{animation:export-spin .9s linear infinite}@keyframes export-spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

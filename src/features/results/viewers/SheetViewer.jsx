import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../../i18n/index.js';
import { cx } from '../../../lib/format.js';

// Spreadsheet preview: a grid per sheet with column letters and row numbers and sheet tabs at
// the bottom, built from the saved cell values. Matched rows are highlighted.
const CELL = /^(.*) \(([A-Z]+)(\d+)\): ([\s\S]*)$/;
const colIndex = (letters) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const colName = (index) => { let s = ''; for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

function toSheets(sections) {
  const sheets = new Map();
  for (const section of sections) {
    const { sheet, row } = section.source ?? {};
    if (!sheet) continue;
    const entry = sheets.get(sheet) ?? { name: sheet, rows: new Map(), cols: 0 };
    const cells = new Map();
    for (const part of section.text.split(' | ')) {
      const match = CELL.exec(part);
      if (!match) continue;
      const col = colIndex(match[2]);
      cells.set(col, match[4]);
      entry.cols = Math.max(entry.cols, col);
    }
    entry.rows.set(row, cells);
    sheets.set(sheet, entry);
  }
  return [...sheets.values()].map((sheet) => ({ ...sheet, rowNumbers: [...sheet.rows.keys()].sort((a, b) => a - b) }));
}

// Grids per section list (the engine worker parses the stored workbook; the page only lays
// out cells). Reopening a workbook shows it immediately.
const parsed = new WeakMap();
function sheetsOf(sections) {
  if (!sections) return [];
  if (!parsed.has(sections)) parsed.set(sections, toSheets(sections));
  return parsed.get(sections);
}

export function SheetViewer({ sections, hits, onReady }) {
  const rootRef = useRef(null);
  const sheets = useMemo(() => sheetsOf(sections), [sections]);
  const hitRows = useMemo(() => new Set((hits ?? []).filter((h) => h.source?.sheet).map((h) => `${h.source.sheet}#${h.source.row}`)), [hits]);
  const firstHitSheet = hits?.find((h) => h.source?.sheet)?.source.sheet;
  const [active, setActive] = useState(null);
  const current = sheets?.find((s) => s.name === (active ?? firstHitSheet)) ?? sheets?.[0];
  useEffect(() => {
    const frame = requestAnimationFrame(() => { rootRef.current?.querySelector('tr.is-hit')?.scrollIntoView({ block: 'center' }); onReady?.(); });
    return () => cancelAnimationFrame(frame);
  }, [current, hits]);
  if (!sheets) return <p className="reader-status">{t('reader.loading')}</p>;
  if (!current) return <p className="reader-status is-error">{t('reader.previewFailed')}</p>;
  const cols = Array.from({ length: current.cols }, (_, i) => i + 1);
  return (
    <div ref={rootRef} className="sheet-view">
      <div className="sheet-grid">
        <table>
          <thead><tr><th className="sheet-corner" />{cols.map((c) => <th key={c}>{colName(c)}</th>)}</tr></thead>
          <tbody>
            {current.rowNumbers.map((row) => (
              <tr key={row} className={cx(hitRows.has(`${current.name}#${row}`) && 'is-hit', row === current.rowNumbers[0] && 'is-header')}>
                <th>{row}</th>
                {cols.map((c) => <td key={c}>{current.rows.get(row).get(c) ?? ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sheet-tabs" role="tablist" aria-label={t('reader.sheets')}>
        {sheets.map((sheet) => (
          <button key={sheet.name} type="button" role="tab" aria-selected={sheet === current} className={cx(sheet === current && 'is-on')} onClick={() => setActive(sheet.name)}>{sheet.name}</button>
        ))}
      </div>
    </div>
  );
}

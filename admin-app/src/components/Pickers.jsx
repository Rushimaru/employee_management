import React, { useEffect, useMemo, useRef, useState } from 'react';

export function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

export function WatchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <polyline points="12 9 12 12 14 13.5" />
      <path d="M16.51 17.35l-.35 3.83a2 2 0 0 1-2 1.82H9.83a2 2 0 0 1-2-1.82l-.35-3.83m.01-10.7l.35-3.83A2 2 0 0 1 9.83 1h4.35a2 2 0 0 1 2 1.82l.35 3.83" />
    </svg>
  );
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatIso(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isoToDmy(iso) {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso || '');
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function parseUserDateToIso(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const mon = Number(dmy[2]);
    const yr = Number(dmy[3]);
    const dt = new Date(yr, mon - 1, day);
    if (dt.getFullYear() === yr && dt.getMonth() === mon - 1 && dt.getDate() === day) {
      return `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }
  const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) return raw;
  return null;
}

export function DatePickerInput({
  value,
  onChange,
  placeholder = 'DD/MM/YYYY',
  allowClear = false,
  width = 160,
}) {
  const [open, setOpen] = useState(false);
  const [draftText, setDraftText] = useState(() => isoToDmy(value));
  const rootRef = useRef(null);

  useEffect(() => {
    setDraftText(isoToDmy(value));
  }, [value]);

  const initialDate = useMemo(() => {
    const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      return { year: Number(m[1]), month: Number(m[2]) - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [value]);

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);

  useEffect(() => {
    if (open) {
      setViewYear(initialDate.year);
      setViewMonth(initialDate.month);
    }
  }, [open, initialDate.year, initialDate.month]);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const todayStr = useMemo(() => {
    const d = new Date();
    return formatIso(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);

  const stepMonth = (delta) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  };

  return (
    <div className="picker-wrap" ref={rootRef} style={{ width }}>
      <div className="picker-input-box">
        <input
          value={draftText}
          onChange={(e) => {
            const next = e.target.value;
            setDraftText(next);
            if (!next.trim()) {
              onChange('');
              return;
            }
            const parsed = parseUserDateToIso(next);
            if (parsed) onChange(parsed);
          }}
          onBlur={() => setDraftText(isoToDmy(value))}
          placeholder={placeholder}
        />
        <button
          type="button"
          className="picker-icon-btn"
          title="Open Calendar"
          onClick={() => setOpen((prev) => !prev)}
        >
          <CalendarIcon />
        </button>
      </div>

      {open && (
        <div className="picker-popover cal-popover">
          <div className="cal-head">
            <button type="button" className="cal-nav-btn" onClick={() => stepMonth(-1)}>
              ‹
            </button>
            <span className="cal-title">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button type="button" className="cal-nav-btn" onClick={() => stepMonth(1)}>
              ›
            </button>
          </div>
          <div className="cal-grid">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
              <div key={d} className="cal-dow">
                {d}
              </div>
            ))}
            {calendarDays.map((day, idx) => {
              if (!day) return <div key={`e-${idx}`} />;
              const iso = formatIso(viewYear, viewMonth, day);
              const isSelected = iso === value;
              const isToday = iso === todayStr;
              return (
                <button
                  key={iso}
                  type="button"
                  className={`cal-day ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <div className="cal-foot">
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => {
                onChange(todayStr);
                setOpen(false);
              }}
            >
              Today
            </button>
            {allowClear && (
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function TimePickerInput({
  value,
  onChange,
  ampm = 'AM',
  onAmPmChange,
  combinedMode = false,
  mode24 = false,
  placeholder = '09:30 AM',
  width,
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  const parsed = useMemo(() => {
    const raw = String(value || '').trim();
    if (mode24) {
      const m24 = raw.match(/^(\d{1,2}):(\d{2})$/);
      return {
        hour: m24 ? String(Math.min(23, Math.max(0, Number(m24[1])))).padStart(2, '0') : '19',
        minute: m24 ? String(Math.min(59, Math.max(0, Number(m24[2])))).padStart(2, '0') : '00',
        ap: '',
      };
    }
    const m12 = raw.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
    const detectedAp = m12 && m12[3] ? m12[3].toUpperCase() : ampm || 'AM';
    let h = m12 ? Number(m12[1]) : 9;
    if (h < 1 || h > 12) h = 9;
    const min = m12 ? Math.min(59, Math.max(0, Number(m12[2]))) : 0;
    return {
      hour: String(h).padStart(2, '0'),
      minute: String(min).padStart(2, '0'),
      ap: detectedAp,
    };
  }, [value, ampm, mode24]);

  const [selHour, setSelHour] = useState(parsed.hour);
  const [selMin, setSelMin] = useState(parsed.minute);
  const [selAp, setSelAp] = useState(parsed.ap);

  useEffect(() => {
    if (open) {
      setSelHour(parsed.hour);
      setSelMin(parsed.minute);
      setSelAp(parsed.ap);
    }
  }, [open, parsed.hour, parsed.minute, parsed.ap]);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const commitTime = (h, m, ap) => {
    const cleanH = String(h).padStart(2, '0');
    const cleanM = String(m).padStart(2, '0');
    if (mode24) {
      onChange(`${cleanH}:${cleanM}`);
    } else if (combinedMode) {
      onChange(`${cleanH}:${cleanM} ${ap}`);
    } else {
      onChange(`${cleanH}:${cleanM}`);
      if (onAmPmChange) onAmPmChange(ap);
    }
  };

  const hoursList = mode24
    ? Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
    : Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  const minsList = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

  return (
    <div className="picker-wrap" ref={rootRef} style={width ? { width } : { flex: 1 }}>
      <div className="row" style={{ gap: 6 }}>
        <div className="picker-input-box" style={{ flex: 1 }}>
          <input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
          />
          <button
            type="button"
            className="picker-icon-btn"
            title="Select Time"
            onClick={() => setOpen((prev) => !prev)}
          >
            <WatchIcon />
          </button>
        </div>
        {!combinedMode && !mode24 && (
          <select
            style={{ width: 72, flexShrink: 0 }}
            value={ampm}
            onChange={(e) => onAmPmChange && onAmPmChange(e.target.value)}
          >
            <option value="AM">AM</option>
            <option value="PM">PM</option>
          </select>
        )}
      </div>

      {open && (
        <div className="picker-popover time-popover">
          <div className="time-head">
            <span>Select Time</span>
            {!mode24 && (
              <div className="ampm-toggle">
                {['AM', 'PM'].map((ap) => (
                  <button
                    key={ap}
                    type="button"
                    className={`ampm-btn ${selAp === ap ? 'active' : ''}`}
                    onClick={() => setSelAp(ap)}
                  >
                    {ap}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="time-cols">
            <div>
              <div className="time-col-label">Hour</div>
              <div className="time-grid">
                {hoursList.map((h) => (
                  <button
                    key={h}
                    type="button"
                    className={`time-cell ${selHour === h ? 'selected' : ''}`}
                    onClick={() => setSelHour(h)}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="time-col-label">Min</div>
              <div className="time-grid">
                {minsList.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`time-cell ${selMin === m ? 'selected' : ''}`}
                    onClick={() => setSelMin(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="cal-foot" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => {
                const now = new Date();
                if (mode24) {
                  commitTime(now.getHours(), now.getMinutes(), '');
                } else {
                  const ap = now.getHours() >= 12 ? 'PM' : 'AM';
                  const h12 = now.getHours() % 12 || 12;
                  commitTime(h12, now.getMinutes(), ap);
                }
                setOpen(false);
              }}
            >
              Now
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => {
                commitTime(selHour, selMin, selAp);
                setOpen(false);
              }}
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

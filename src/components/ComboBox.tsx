import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface ComboOption {
  value: string;
  label: string;
}

export interface ComboGroup {
  label: string;
  options: ComboOption[];
}

/**
 * Searchable single-value combo. Groups stay visible when the field is opened.
 * With allowCustom, text that is not in the list is kept as the value.
 */
export function ComboBox({
  value,
  groups,
  onChange,
  allowCustom = false,
  placeholder,
  ariaLabel,
}: {
  value: string;
  groups: ComboGroup[];
  onChange: (value: string) => void;
  allowCustom?: boolean;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const flat = useMemo(() => groups.flatMap((g) => g.options), [groups]);
  const selected = flat.find((o) => o.value === value);
  const shown = query !== null ? query : (selected?.label ?? value);
  const q = (query ?? '').trim().toLowerCase();
  const filtered = useMemo(() => {
    if (query === null || q === '') return groups.map((g) => ({ ...g, options: g.options.filter((o) => o.value !== '') }));
    return groups
      .map((g) => ({
        ...g,
        options: g.options.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)),
      }))
      .filter((g) => g.options.length > 0);
  }, [groups, q, query]);
  const filteredFlat = filtered.flatMap((g) => g.options);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useEffect(() => setActive(0), [q, open]);

  const pick = (next: string) => {
    onChange(next);
    setQuery(null);
    setOpen(false);
  };

  const commitQuery = () => {
    if (query !== null) {
      const typed = query.trim();
      if (allowCustom && typed) onChange(typed);
      else {
        const exact = flat.find((o) => o.label.toLowerCase() === typed.toLowerCase() || o.value.toLowerCase() === typed.toLowerCase());
        if (exact) onChange(exact.value);
      }
    }
    setQuery(null);
    setOpen(false);
  };

  return (
    <div className="combo" ref={rootRef}>
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={shown}
        onFocus={() => {
          setQuery(null);
          setOpen(true);
        }}
        onClick={() => {
          // A second click while the field is already focused does not fire focus again.
          setQuery(null);
          setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onBlur={() => {
          // Option clicks call preventDefault on mousedown, so blur means a real leave.
          window.setTimeout(() => {
            if (!rootRef.current?.contains(document.activeElement)) commitQuery();
          }, 0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, Math.max(filteredFlat.length - 1, 0)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const opt = filteredFlat[active];
            if (open && opt) pick(opt.value);
            else commitQuery();
          } else if (e.key === 'Escape') {
            setQuery(null);
            setOpen(false);
          }
        }}
      />
      {open && filtered.length > 0 && (
        <div className="combo-list" id={listId} role="listbox">
          {filtered.map((g) => (
            <div key={g.label} className="combo-group">
              <div className="combo-group-label">{g.label}</div>
              {g.options.map((o) => {
                const idx = filteredFlat.indexOf(o);
                const on = o.value === value;
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    key={`${g.label}:${o.value}`}
                    className={`combo-option${idx === active ? ' active' : ''}${on ? ' on' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => pick(o.value)}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

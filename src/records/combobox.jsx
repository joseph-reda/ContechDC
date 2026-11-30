import { useEffect, useId, useMemo, useRef, useState } from "react";
import "./combobox.css";

/**
 * A filter control you can type into: the list narrows as you type, the
 * keyboard drives it, and a free-text value can be used when the list has no
 * exact match (useful for descriptions and locations).
 */
export function Combobox({
  label,
  value,
  options,
  onChange,
  placeholder = "All",
  allowCustom = false,
  customLabel = "Use",
  id,
}) {
  const generatedId = useId();
  const controlId = id || `cb-${generatedId}`;
  const listId = `${controlId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const triggerRef = useRef(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) => option.toLowerCase().includes(needle));
  }, [options, query]);

  const showCustom = allowCustom && query.trim() && !options.some((o) => o.toLowerCase() === query.trim().toLowerCase());
  const visible = showCustom ? [`${customLabel} “${query.trim()}”`, ...filtered] : filtered;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const choose = (index) => {
    const chosen = visible[index];
    if (chosen === undefined) return;
    if (index === 0 && showCustom) onChange(query.trim());
    else onChange(chosen);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onListKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, visible.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="rcb" ref={rootRef}>
      <label className="rcb__label" htmlFor={controlId}>
        {label}
      </label>

      <div className="rcb__control">
        <button
          type="button"
          ref={triggerRef}
          id={controlId}
          className={`rcb__trigger ${open ? "is-open" : ""} ${value ? "has-value" : ""}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((state) => !state)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          <span className="rcb__value">{value || placeholder}</span>
          <span className="rcb__chevron" aria-hidden="true">
            <svg viewBox="0 0 10 6">
              <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </span>
        </button>

        {value ? (
          <button
            type="button"
            className="rcb__clear"
            aria-label={`Clear ${label}`}
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
          >
            ×
          </button>
        ) : null}

        {open ? (
          <div className="rcb__popup">
            <input
              ref={inputRef}
              className="rcb__search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label={`Search ${label}`}
              placeholder="Type to narrow the list"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onListKeyDown}
            />

            <ul className="rcb__list" id={listId} role="listbox" aria-label={label}>
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={!value}
                  className={`rcb__option ${!value ? "is-selected" : ""} ${activeIndex === 0 && !visible.length ? "is-active" : ""}`}
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  <span className="rcb__option-text">{placeholder}</span>
                </button>
              </li>

              {visible.length === 0 ? (
                <li className="rcb__empty">No match. Keep typing to use the text as a filter.</li>
              ) : (
                visible.map((option, index) => {
                  const isCustom = showCustom && index === 0;
                  const optionValue = isCustom ? query.trim() : option;
                  return (
                    <li key={`${option}-${index}`}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={String(value).toLowerCase() === optionValue.toLowerCase()}
                        className={`rcb__option ${index === activeIndex ? "is-active" : ""} ${
                          String(value).toLowerCase() === optionValue.toLowerCase() ? "is-selected" : ""
                        }`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => choose(index)}
                      >
                        <span className="rcb__option-text">{option}</span>
                        {isCustom ? <span className="rcb__option-hint">search</span> : null}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

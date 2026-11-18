/**
 * Compact inspector rows: a label on the left, the value on the right, as in
 * an inset grouped list. Number fields take "3,5" and "3.5" and commit on
 * Enter or when they lose focus; Esc puts the old value back.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { currentLocale, useLang } from '../../../i18n';
import { formatLengthValue, parseNumber } from '../model/format';

export function Row({ label, htmlFor, children, help }: { label: ReactNode; htmlFor?: string; children: ReactNode; help?: ReactNode }) {
  return (
    <div className="pl-row">
      <div className="pl-row__main">
        <label className="pl-row__label" htmlFor={htmlFor}>
          {label}
        </label>
        <div className="pl-row__control">{children}</div>
      </div>
      {help && <p className="pl-row__help">{help}</p>}
    </div>
  );
}

export function Group({ title, children, action }: { title?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="pl-group">
      {(title || action) && (
        <header className="pl-group__header">
          {title && <h3 className="pl-group__title">{title}</h3>}
          {action}
        </header>
      )}
      <div className="pl-group__body">{children}</div>
    </section>
  );
}

function useDraftText(value: string) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value);
  }, [value]);
  return { text, setText, focused };
}

export function NumberField({
  label,
  value,
  onCommit,
  unit = 'm',
  min = -Infinity,
  max = Infinity,
  digits = 2,
  help,
  disabled,
}: {
  label: ReactNode;
  value: number;
  onCommit: (value: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  digits?: number;
  help?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  const locale = currentLocale(useLang());
  const shown = formatLengthValue(value, locale, digits);
  const { text, setText, focused } = useDraftText(shown);
  const commit = () => {
    const parsed = parseNumber(text);
    if (parsed === null) {
      setText(shown);
      return;
    }
    const v = Math.min(max, Math.max(min, parsed));
    setText(formatLengthValue(v, locale, digits));
    if (Math.abs(v - value) > 1e-9) onCommit(v);
  };
  return (
    <Row label={label} htmlFor={id} help={help}>
      <span className={`pl-input${disabled ? ' is-disabled' : ''}`}>
        <input
          id={id}
          className="pl-input__field tabular"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          value={text}
          disabled={disabled}
          onFocus={(e) => {
            focused.current = true;
            e.currentTarget.select();
          }}
          onBlur={() => {
            focused.current = false;
            commit();
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setText(shown);
              focused.current = false;
              e.currentTarget.blur();
            }
          }}
        />
        {unit && <span className="pl-input__unit">{unit}</span>}
      </span>
    </Row>
  );
}

export function TextField({
  label,
  value,
  onCommit,
  onType,
  maxLength = 60,
  help,
}: {
  label: ReactNode;
  value: string;
  onCommit: (value: string) => void;
  onType?: (value: string) => void;
  maxLength?: number;
  help?: ReactNode;
}) {
  const id = useId();
  const { text, setText, focused } = useDraftText(value);
  const commit = () => {
    const v = text.trim().slice(0, maxLength);
    if (!v) {
      setText(value);
      onType?.(value);
      return;
    }
    setText(v);
    if (v !== value) onCommit(v);
  };
  return (
    <Row label={label} htmlFor={id} help={help}>
      <span className="pl-input pl-input--text">
        <input
          id={id}
          className="pl-input__field"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={maxLength}
          value={text}
          onFocus={() => (focused.current = true)}
          onBlur={() => {
            focused.current = false;
            commit();
          }}
          onChange={(e) => {
            setText(e.target.value);
            onType?.(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setText(value);
              onType?.(value);
              focused.current = false;
              e.currentTarget.blur();
            }
          }}
        />
      </span>
    </Row>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: ReactNode;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <span className="pl-select">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="pl-select__chevron">
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Row>
  );
}

/** A range slider whose value shows beside its label. */
export function SliderField({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  onCommit,
}: {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  onCommit?: () => void;
}) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="pl-slider">
      <div className="pl-slider__head">
        <label htmlFor={id}>{label}</label>
        <span className="tabular">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
    </div>
  );
}

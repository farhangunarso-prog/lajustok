import { useId } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';

interface FieldChrome {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean | undefined;
  /** Id elemen pesan error eksternal (dipakai bila `hideError`). */
  errorId?: string | undefined;
  /** Pesan error dirender pemanggil di tempat lain. */
  hideError?: boolean | undefined;
}

function useFieldIds(chrome: FieldChrome) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = chrome.errorId ?? `${id}-err`;
  const invalid = Boolean(chrome.error);
  const describedBy =
    [chrome.hint ? hintId : '', invalid ? errId : ''].filter((part) => part.length > 0).join(' ') || undefined;
  return { id, hintId, errId, invalid, describedBy };
}

function FieldFrame({
  id,
  hintId,
  errId,
  chrome,
  children,
}: {
  id: string;
  hintId: string;
  errId: string;
  chrome: FieldChrome;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {chrome.label}
        {chrome.required ? <span className="ml-1 font-normal text-[#5B5B73]">(wajib)</span> : null}
      </label>
      {children}
      {chrome.hint ? (
        <p id={hintId} className="text-xs leading-snug text-[#5B5B73]">
          {chrome.hint}
        </p>
      ) : null}
      {chrome.hideError ? null : (
        <div id={errId} aria-live="polite">
          {chrome.error ? (
            <p className="mt-0.5 flex items-start gap-1 text-sm font-medium text-danger-ink">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger" />
              <span>{chrome.error}</span>
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

type InputAttrs = Omit<ComponentProps<'input'>, 'id' | 'aria-invalid' | 'aria-describedby'>;

export function TextField({
  label,
  error,
  hint,
  required,
  errorId,
  hideError,
  className,
  ...input
}: FieldChrome & InputAttrs) {
  const chrome: FieldChrome = { label, error, hint, required, errorId, hideError };
  const { id, hintId, errId, invalid, describedBy } = useFieldIds(chrome);
  return (
    <FieldFrame id={id} hintId={hintId} errId={errId} chrome={chrome}>
      <input
        id={id}
        aria-invalid={invalid}
        aria-required={required ? true : undefined}
        aria-describedby={describedBy}
        className={`field-input ${className ?? ''}`}
        {...input}
      />
    </FieldFrame>
  );
}

type IntegerAttrs = Omit<InputAttrs, 'value' | 'onChange' | 'type' | 'inputMode' | 'pattern'>;

const BLOCKED_NUMERIC_KEYS = new Set(['e', 'E', '+', '-', '.', ',']);

/** Input bilangan bulat: memblokir e/+/-/desimal, menyaring paste non-angka, boleh dikosongkan sementara. */
export function IntegerField({
  value,
  onValueChange,
  ...rest
}: FieldChrome & IntegerAttrs & { value: string; onValueChange: (next: string) => void }) {
  return (
    <TextField
      {...rest}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      value={value}
      onKeyDown={(event) => {
        if (BLOCKED_NUMERIC_KEYS.has(event.key)) {
          event.preventDefault();
        }
        rest.onKeyDown?.(event);
      }}
      onChange={(event) => onValueChange(event.target.value.replace(/\D/g, ''))}
    />
  );
}

type SelectAttrs = Omit<ComponentProps<'select'>, 'id' | 'aria-invalid' | 'aria-describedby'>;

export function SelectField({
  label,
  error,
  hint,
  required,
  errorId,
  hideError,
  className,
  children,
  ...select
}: FieldChrome & SelectAttrs) {
  const chrome: FieldChrome = { label, error, hint, required, errorId, hideError };
  const { id, hintId, errId, invalid, describedBy } = useFieldIds(chrome);
  return (
    <FieldFrame id={id} hintId={hintId} errId={errId} chrome={chrome}>
      <select
        id={id}
        aria-invalid={invalid}
        aria-required={required ? true : undefined}
        aria-describedby={describedBy}
        className={`field-input ${className ?? ''}`}
        {...select}
      >
        {children}
      </select>
    </FieldFrame>
  );
}

type TextAreaAttrs = Omit<ComponentProps<'textarea'>, 'id' | 'aria-invalid' | 'aria-describedby'>;

export function TextAreaField({
  label,
  error,
  hint,
  required,
  errorId,
  hideError,
  className,
  ...area
}: FieldChrome & TextAreaAttrs) {
  const chrome: FieldChrome = { label, error, hint, required, errorId, hideError };
  const { id, hintId, errId, invalid, describedBy } = useFieldIds(chrome);
  return (
    <FieldFrame id={id} hintId={hintId} errId={errId} chrome={chrome}>
      <textarea
        id={id}
        rows={3}
        aria-invalid={invalid}
        aria-required={required ? true : undefined}
        aria-describedby={describedBy}
        className={`field-input ${className ?? ''}`}
        {...area}
      />
    </FieldFrame>
  );
}

export function CheckboxField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-5 accent-accent-accessible"
      />
      {label}
    </label>
  );
}

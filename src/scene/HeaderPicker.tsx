import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { LanguageFlag } from '../preferences';
import type { ServerStatus } from '../serverDirectoryTypes';
import { ServerStatusIndicator } from '../layout/StatusDot';
import { useHeaderDisclosure } from './useHeaderDisclosure';
import { matchesPickerSearch } from './pickerSearch.mts';
import { followPageLink } from '../navigation';

type Option<Value extends string> = {
  value: Value;
  label: string;
  lang?: string;
  flag?: LanguageFlag;
  swatchColor?: string;
  iconSrc?: string;
  fallbackIconSrc?: string;
  detailHref?: string;
  detailContent?: ReactNode;
  icon?: ReactNode;
  status?: { value: ServerStatus; label: string };
  placeholder?: boolean;
  searchLabel?: string;
};

type HeaderPickerProps<Value extends string> = {
  label: string;
  value: Value;
  options: readonly Option<Value>[];
  swatches?: boolean;
  disabled?: boolean;
  search?: { label: string; empty: string };
  showDetails?: boolean;
  onOpen?: () => void;
  onChange: (value: Value) => void;
};

function renderPickerIcon(option: { iconSrc?: string; fallbackIconSrc?: string } | undefined,
  loading: 'lazy' | 'eager', size = 20) {
  const src = option?.iconSrc ?? option?.fallbackIconSrc;
  if (!src) return null;
  return <img key={src} className="header-picker-option-icon" src={src} alt="" width={size} height={size}
    loading={loading} decoding="async" onError={event => {
      const image = event.currentTarget;
      const fallback = option?.fallbackIconSrc;
      if (fallback && image.getAttribute('src') !== fallback) image.src = fallback;
      else image.hidden = true;
    }} />;
}

export function HeaderPicker<Value extends string>({ label, value, options, swatches = false, disabled = false, search,
  showDetails, onOpen, onChange }: HeaderPickerProps<Value>) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [detailValue, setDetailValue] = useState<Value>();
  const touchPreview = useRef<Value | undefined>(undefined);
  const visible = search ? options.filter(option => matchesPickerSearch(query, option.label, option.searchLabel)) : options;
  const detail = detailValue === undefined ? undefined : visible.find(option => option.value === detailValue);
  const { open, setOpen, root, trigger, closeAndFocus, onBlur, onKeyDown } = useHeaderDisclosure();
  const selected = options.find(option => option.value === value);
  const selectedLabel = selected?.status ? `${selected.label} (${selected.status.label})` : selected?.label;
  const triggerLabel = selectedLabel ? `${label}: ${selectedLabel}` : label;

  useEffect(() => {
    if (!open) setQuery('');
    else if (searchInput.current) searchInput.current.focus();
    else {
      const selectedOption = list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      (selectedOption ?? list.current?.querySelector<HTMLButtonElement>('[role="option"]'))?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled, setOpen]);

  function openPicker() {
    if (open) return;
    setDetailValue(undefined);
    touchPreview.current = undefined;
    onOpen?.();
    setOpen(true);
  }

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab' && event.shiftKey) {
      event.preventDefault();
      if (searchInput.current) searchInput.current.focus();
      else closeAndFocus();
      return;
    }

    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    const position = buttons.findIndex(button => button === document.activeElement);
    const row = swatches ? Number(getComputedStyle(event.currentTarget).getPropertyValue('--swatch-columns')) : 1;
    const positions: Record<string, number> = {
      ArrowDown: position + row,
      ArrowUp: position - row,
      ArrowRight: position + 1,
      ArrowLeft: position - 1,
      Home: 0,
      End: buttons.length - 1,
    };
    const next = positions[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (searchInput.current && event.key === 'ArrowUp' && next < 0) searchInput.current.focus();
    else buttons[Math.min(Math.max(next, 0), buttons.length - 1)]?.focus();
  }

  const listbox = <div className={`header-picker-options${search ? '' : ' header-popup'}`}
    id={id} ref={list} role="listbox" aria-label={label} onKeyDown={moveFocus}>{visible.map(renderOption)}</div>;

  function renderOption(option: Option<Value>) {
    return <button
      key={option.value}
      type="button"
      role="option"
      data-placeholder={option.placeholder || undefined}
      aria-selected={option.value === value}
      aria-label={swatches ? option.label : option.status ? `${option.label} (${option.status.label})` : undefined}
      lang={option.lang}
      title={swatches || (search && !showDetails && !option.status) ? option.label : option.status?.label}
      tabIndex={-1}
      onPointerEnter={showDetails ? event => {
        if (event.pointerType !== 'touch') setDetailValue(option.value || undefined);
      } : undefined}
      onFocus={showDetails ? () => setDetailValue(option.value || undefined) : undefined}
      onClick={event => {
        if (showDetails && option.detailHref && event.nativeEvent instanceof PointerEvent &&
          event.nativeEvent.pointerType === 'touch' && touchPreview.current !== option.value) {
          touchPreview.current = option.value;
          setDetailValue(option.value);
          return;
        }
        onChange(option.value);
        closeAndFocus();
      }}
    >
      {swatches ? (
        <span className="header-color-swatch" style={{ backgroundColor: option.swatchColor }} aria-hidden="true" />
      ) : (
        <>
          {option.flag && <span className="header-language-flag" data-flag={option.flag} aria-hidden="true" />}
          {option.status && <ServerStatusIndicator status={option.status.value} />}
          {renderPickerIcon(option, 'lazy')}
          {option.icon}
          {option.placeholder && <span aria-hidden="true">›</span>}
          <span className="header-picker-option-label">{option.label}</span>
          {option.placeholder && <span aria-hidden="true">‹</span>}
        </>
      )}
    </button>;
  }

  return (
    <div className="header-picker" data-swatches={swatches} ref={root} onBlur={onBlur} onKeyDown={onKeyDown}>
      <button
        className="header-picker-trigger"
        data-compact={swatches || Boolean(selected?.flag)}
        type="button"
        ref={trigger}
        disabled={disabled}
        aria-label={triggerLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        title={triggerLabel}
        onClick={() => { if (open) setOpen(false); else openPicker(); }}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            openPicker();
          }
        }}
      >
        {swatches ? (
          <span className="header-color-swatch" style={{ backgroundColor: selected?.swatchColor }} aria-hidden="true" />
        ) : selected?.flag ? (
          <span className="header-language-flag" data-flag={selected.flag} aria-hidden="true" />
        ) : (
          <>
            {selected?.status && <ServerStatusIndicator status={selected.status.value} />}
            {renderPickerIcon(selected, 'eager')}
            {selected?.icon}
            <span className="header-picker-label" lang={selected?.lang}>{selected?.label}</span>
          </>
        )}
        <span className="header-picker-arrow" aria-hidden="true" />
      </button>
      {open && (search ? <div className="header-picker-search-popup header-popup">
        <input ref={searchInput} type="search" aria-label={search.label} placeholder={search.label} value={query}
          aria-controls={id} onChange={event => {
            setQuery(event.target.value);
            setDetailValue(undefined);
            touchPreview.current = undefined;
            if (list.current) list.current.scrollTop = 0;
          }} onKeyDown={event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            const buttons = list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
            if (buttons?.length) buttons[event.key === 'ArrowDown' ? 0 : buttons.length - 1].focus();
          }} />
        {listbox}
        {!visible.length && <p role="status">{search.empty}</p>}
        {showDetails && detail && <div className="header-picker-option-detail">
          <div className="header-picker-option-detail-card">
            {detail.detailHref
              ? <a className="header-picker-option-detail-heading" href={detail.detailHref}
                onClick={event => { if (followPageLink(event)) closeAndFocus(); }}>
                {renderPickerIcon(detail, 'eager', 32)}<strong>{detail.label}</strong>
              </a>
              : <div className="header-picker-option-detail-heading">
                {renderPickerIcon(detail, 'eager', 32)}<strong>{detail.label}</strong>
              </div>}
            {detail.detailContent}
          </div>
        </div>}
      </div> : listbox)}
    </div>
  );
}

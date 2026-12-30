'use client';

import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { CheckIcon, ChevronDownIcon } from './icons';
import styles from './select.module.css';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly detail?: string;
}

/** Tallest the list gets, as in the stylesheet. */
const LIST_HEIGHT = 264;
const OPTION_HEIGHT = 40;
const TYPING_PAUSE_MS = 600;

/**
 * A dropdown that looks the same in every browser. It follows the select-only
 * combobox pattern: focus stays on the button, and the list is steered from there.
 */
export function Select({
  id,
  name,
  label,
  options,
  value,
  onChange,
  className = '',
  dark = false,
  invalid = false,
  describedBy,
}: {
  readonly id?: string;
  readonly name: string;
  readonly label: string;
  readonly options: readonly SelectOption[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly className?: string | undefined;
  readonly dark?: boolean;
  readonly invalid?: boolean;
  readonly describedBy?: string | undefined;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const [active, setActive] = useState(0);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const selected = options[selectedIndex];
  const optionId = (index: number) => `${listId}-${index}`;

  useEffect(() => {
    if (open) {
      document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [open, active, listId]);

  // A tap on empty space does not take the focus away on a phone.
  useEffect(() => {
    if (!open) {
      return;
    }
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function show(index = selectedIndex) {
    const box = buttonRef.current?.getBoundingClientRect();
    if (box) {
      const below = window.innerHeight - box.bottom;
      setAbove(below < Math.min(options.length * OPTION_HEIGHT, LIST_HEIGHT) && box.top > below);
    }
    setActive(index);
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (option && option.value !== value) {
      onChange(option.value);
    }
    setOpen(false);
  }

  function findTyped(key: string) {
    const now = Date.now();
    const continued = now - typed.current.at < TYPING_PAUSE_MS;
    const text = (continued ? typed.current.text : '') + key.toLowerCase();
    typed.current = { text, at: now };
    // The same letter again moves on to the next match.
    const search = [...text].every((letter) => letter === text[0]) ? text.slice(0, 1) : text;
    const from = (open ? active : selectedIndex) + (search.length === 1 ? 1 : 0);
    for (let step = 0; step < options.length; step += 1) {
      const index = (from + step) % options.length;
      if (options[index]?.label.toLowerCase().startsWith(search)) {
        show(index);
        return;
      }
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey) {
      return;
    }
    const last = options.length - 1;
    const stillTyping = Date.now() - typed.current.at < TYPING_PAUSE_MS;
    if (event.key === 'Tab') {
      if (open) {
        choose(active);
      }
      return;
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      show(open ? Math.min(active + 1, last) : selectedIndex);
    } else if (event.key === 'ArrowUp') {
      show(open ? Math.max(active - 1, 0) : selectedIndex);
    } else if (event.key === 'Home') {
      show(0);
    } else if (event.key === 'End') {
      show(last);
    } else if (event.key.length === 1 && (event.key !== ' ' || stillTyping)) {
      findTyped(event.key);
    } else {
      // Enter and space press the button.
      return;
    }
    event.preventDefault();
  }

  return (
    <div
      ref={rootRef}
      className={`${styles.root} ${dark ? styles.dark : ''}`}
      onBlur={() => setOpen(false)}
    >
      <input type="hidden" name={name} value={value} />
      <button
        ref={buttonRef}
        id={id}
        type="button"
        role="combobox"
        className={`${styles.button} ${className}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onKeyDown={onKeyDown}
        onClick={(event) => {
          // Safari does not focus a button on a click.
          event.currentTarget.focus();
          if (!open) {
            show();
          } else if (event.detail === 0) {
            choose(active);
          } else {
            setOpen(false);
          }
        }}
      >
        <span className={styles.value}>
          {selected?.label}
          {selected?.detail ? <span className={styles.detail}> {selected.detail}</span> : null}
        </span>
        <ChevronDownIcon size={16} className={styles.chevron} />
      </button>
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className={`${styles.list} ${above ? styles.above : ''}`}
          // Keeps the focus on the button.
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={optionId(index)}
              role="option"
              aria-selected={index === selectedIndex}
              className={`${styles.option} ${index === active ? styles.active : ''}`}
              onPointerMove={() => setActive(index)}
              onClick={() => choose(index)}
            >
              <span className={styles.value}>
                {option.label}
                {option.detail ? <span className={styles.detail}> {option.detail}</span> : null}
              </span>
              <CheckIcon size={16} className={styles.check} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

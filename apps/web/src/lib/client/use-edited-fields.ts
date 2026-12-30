'use client';

import { useState } from 'react';

import type { ActionState } from '../action-state';

const EMPTY_FIELDS: ReadonlySet<string> = new Set();

interface EditedFields {
  readonly state: ActionState;
  readonly fields: ReadonlySet<string>;
}

/** Hides the error of a field once it is edited. A new answer from the server starts over. */
export function useEditedFields(state: ActionState): {
  readonly editedFields: ReadonlySet<string>;
  readonly markEdited: (field: string) => void;
} {
  const [edited, setEdited] = useState<EditedFields | null>(null);
  const editedFields = edited !== null && edited.state === state ? edited.fields : EMPTY_FIELDS;

  function markEdited(field: string): void {
    setEdited((previous) => {
      const base = previous !== null && previous.state === state ? previous.fields : EMPTY_FIELDS;
      if (base.has(field)) {
        return previous;
      }
      const next = new Set(base);
      next.add(field);
      return { state, fields: next };
    });
  }

  return { editedFields, markEdited };
}

export function visibleFieldErrors(
  state: ActionState,
  editedFields: ReadonlySet<string>,
): Readonly<Record<string, string>> {
  const allErrors = state.fieldErrors;
  if (!allErrors) {
    return {};
  }
  const visible: Record<string, string> = {};
  for (const [field, message] of Object.entries(allErrors)) {
    if (!editedFields.has(field)) {
      visible[field] = message;
    }
  }
  return visible;
}

export function shouldShowFormError(
  state: ActionState,
  editedFields: ReadonlySet<string>,
  visibleErrors: Readonly<Record<string, string>>,
): boolean {
  if (state.status !== 'error' || state.message === null) {
    return false;
  }
  return editedFields.size === 0 || Object.keys(visibleErrors).length > 0;
}

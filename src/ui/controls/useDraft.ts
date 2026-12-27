import { useState } from "react";

export interface Draft {
  readonly text: string;
  readonly isRefused: boolean;
  readonly write: (text: string) => void;
  readonly submit: () => void;
  readonly leave: () => void;
  readonly clear: () => void;
}

export function useDraft(value: string, onSubmit: (text: string) => boolean): Draft {
  const [draft, setDraft] = useState<string | null>(null);
  const [isRefused, setIsRefused] = useState(false);

  const clear = (): void => {
    setDraft(null);
    setIsRefused(false);
  };

  const submit = (): void => {
    if (draft === null) {
      return;
    }
    if (draft === value || onSubmit(draft)) {
      clear();
    } else {
      setIsRefused(true);
    }
  };

  return {
    text: draft ?? value,
    isRefused,
    write(text) {
      setDraft(text);
      setIsRefused(false);
    },
    submit,
    leave() {
      if (!isRefused) {
        submit();
      }
    },
    clear,
  };
}

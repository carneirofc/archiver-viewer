import type { InputHTMLAttributes, KeyboardEvent } from "react";
import { type Draft, useDraft } from "./useDraft";

type FieldAttributes = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onSubmit" | "onKeyDown">;

interface DraftInputProps extends FieldAttributes {
  readonly draft: Draft;
}

export function DraftInput({ draft, className = "", ...attributes }: DraftInputProps) {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Enter") {
      draft.submit();
    } else if (event.key === "Escape") {
      draft.clear();
    }
  };
  return (
    <input
      {...attributes}
      className={`field data ${className}`}
      autoComplete="off"
      spellCheck={false}
      aria-invalid={draft.isRefused || undefined}
      value={draft.text}
      onChange={(event) => draft.write(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}

interface DraftFieldProps extends FieldAttributes {
  readonly value: string;
  readonly onSubmit: (text: string) => boolean;
}

export function DraftField({ value, onSubmit, ...attributes }: DraftFieldProps) {
  const draft = useDraft(value, onSubmit);
  return <DraftInput {...attributes} draft={draft} onBlur={draft.leave} />;
}

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Icon } from "../controls/Icon";
import { Region } from "../controls/Region";
import { SearchResults } from "./SearchResults";
import { useServices } from "../services";
import { useStore } from "../useStore";
import styles from "./command.module.css";

const TYPING = "input:not([type=checkbox]):not([type=radio]), select, textarea";

const isTyping = (target: EventTarget | null): boolean => target instanceof Element && target.closest(TYPING) !== null;

export function SearchBox() {
  const { search } = useServices();
  const [text, setText] = useState("");
  const run = useStore(search.state, (state) => state.run);
  const isOpen = useStore(search.state, ({ status }) => status !== "closed");
  const field = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const focusSearch = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "/" && !isTyping(event.target) && document.querySelector("dialog[open]") === null) {
        event.preventDefault();
        field.current?.focus();
        field.current?.select();
      }
    };
    const closeOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node && area.current?.contains(event.target) === false) {
        search.close();
      }
    };
    document.addEventListener("keydown", focusSearch);
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      document.removeEventListener("keydown", focusSearch);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [search]);

  const leave = (): void => {
    search.close();
    field.current?.focus();
  };

  const onFieldKey = (event: KeyboardEvent): void => {
    if (event.key === "Enter" && text.trim() !== "") {
      void search.run(text);
    } else if (event.key === "ArrowDown" && isOpen) {
      event.preventDefault();
      area.current?.querySelector<HTMLInputElement>("tbody input:enabled")?.focus();
    }
  };

  return (
    <div
      ref={area}
      className={styles.searchArea}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isOpen) {
          event.preventDefault();
          leave();
        }
      }}
    >
      <div className={styles.search} role="search">
        <Icon name="search" />
        <input
          ref={field}
          className="field data"
          type="text"
          placeholder="Search ..."
          aria-label="Search PVs"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onFieldKey}
        />
        <kbd aria-hidden="true">/</kbd>
      </div>
      {isOpen && (
        <Region key={run} name="search results" onClose={leave}>
          <SearchResults onCancel={leave} />
        </Region>
      )}
    </div>
  );
}

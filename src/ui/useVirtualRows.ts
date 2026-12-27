import {
  type CSSProperties,
  type RefObject,
  type UIEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { isCompressed, scrollTopOfRow, settledScrollTop, virtualRange } from "./virtualRange";

const ROWS_BEFORE_MEASURING = 40;

export interface VirtualRows {
  readonly container: RefObject<HTMLDivElement | null>;
  readonly first: number;
  readonly last: number;
  readonly before: CSSProperties;
  readonly after: CSSProperties;
  readonly onScroll: (event: UIEvent<HTMLDivElement>) => void;
  readonly reveal: (index: number) => void;
}

export function useVirtualRows(count: number, rowHeight: number): VirtualRows {
  const container = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [visible, setVisible] = useState(ROWS_BEFORE_MEASURING);

  useLayoutEffect(() => {
    const element = container.current;
    if (element === null) {
      return undefined;
    }
    const measure = (): void => {
      if (element.clientHeight > 0) {
        setVisible(Math.ceil(element.clientHeight / rowHeight));
      }
    };
    measure();
    const resizing = new ResizeObserver(measure);
    resizing.observe(element);
    return () => resizing.disconnect();
  }, [rowHeight]);

  const onScroll = useCallback(
    ({ currentTarget }: UIEvent<HTMLDivElement>) => {
      setScrollTop(settledScrollTop({ count, rowHeight, visible }, currentTarget.scrollTop));
    },
    [count, rowHeight, visible]
  );

  const reveal = useCallback(
    (index: number) => {
      const element = container.current;
      if (element === null) {
        return;
      }
      const table = { count, rowHeight, visible };
      const rowTop = scrollTopOfRow(table, index);
      const highest = isCompressed(table) ? rowTop : rowTop + 2 * rowHeight - element.clientHeight;
      element.scrollTop = Math.min(rowTop, Math.max(element.scrollTop, highest));
    },
    [count, rowHeight, visible]
  );

  const { first, last, before, after } = virtualRange({ count, rowHeight, visible }, scrollTop);
  return { container, first, last, before: { height: before }, after: { height: after }, onScroll, reveal };
}

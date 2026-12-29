const MARK = 'meta[name="generator"][content="archiver-viewer-next"]';

export const isViewerPage = (html: string): boolean =>
  new DOMParser().parseFromString(html, "text/html").querySelector(MARK) !== null;

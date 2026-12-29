// A worker that crashes says so in an ErrorEvent. One whose file cannot be loaded gives only a plain Event.
export const isMissingFile = (event: Event): boolean => !("message" in event);

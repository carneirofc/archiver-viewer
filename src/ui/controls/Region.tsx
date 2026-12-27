import type { ReactNode } from "react";
import { describeError } from "../../app/activity";
import { ErrorBoundary } from "./ErrorBoundary";
import { useServices } from "../services";

interface RegionProps {
  readonly name: string;
  readonly onClose?: () => void;
  readonly children: ReactNode;
}

export function Region({ name, onClose, children }: RegionProps) {
  const { viewer } = useServices();
  const report = (error: unknown): void =>
    viewer.notify("error", "Page", `The ${name} could not be shown, error ${describeError(error)}`);
  return (
    <ErrorBoundary name={name} action={onClose && { text: "Close", run: onClose }} onFailure={report}>
      {children}
    </ErrorBoundary>
  );
}

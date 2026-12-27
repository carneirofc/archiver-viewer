import { Component, type ReactNode } from "react";

interface ErrorBoundaryProps {
  readonly name: string;
  readonly action?: { readonly text: string; readonly run: () => void };
  readonly onFailure?: (error: unknown) => void;
  readonly children: ReactNode;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, { readonly hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError(): { readonly hasFailed: boolean } {
    return { hasFailed: true };
  }

  override componentDidCatch(error: unknown): void {
    this.props.onFailure?.(error);
  }

  override render(): ReactNode {
    const {
      name,
      children,
      action = { text: "Try again", run: () => this.setState({ hasFailed: false }) },
    } = this.props;
    if (!this.state.hasFailed) {
      return children;
    }
    return (
      <div className="failure">
        <p>The {name} could not be shown.</p>
        <button type="button" className="button boxed" onClick={action.run}>
          {action.text}
        </button>
      </div>
    );
  }
}

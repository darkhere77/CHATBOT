import React from "react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "An unexpected error occurred in MentoraX.",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-light-surface dark:bg-dark-surface p-6">
          <div className="max-w-lg w-full rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 space-y-4">
            <h2 className="font-headline text-2xl font-bold text-light-on-surface dark:text-dark-on-surface">
              Something needs attention
            </h2>
            <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2.5 font-label text-sm font-semibold cursor-pointer"
            >
              Reload MentoraX
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

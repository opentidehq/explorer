"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

interface PageBoundaryProps {
  /** A new key (another page) tries again. */
  resetKey: string;
  children: ReactNode;
}

/**
 * Keeps one page's failure from blanking the explorer: an object the code did not expect
 * shows a notice in its place, and the header still leads everywhere else.
 */
export class PageBoundary extends Component<
  PageBoundaryProps,
  { error: Error | null; key: string }
> {
  state = { error: null as Error | null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(
    props: PageBoundaryProps,
    state: { error: Error | null; key: string },
  ) {
    return props.resetKey === state.key
      ? null
      : { error: null, key: props.resetKey };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="notice" role="alert">
        <h1>This page could not be drawn.</h1>
        <p>
          <code>{error.message}</code>
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => this.setState({ error: null })}
        >
          Try again
        </button>
      </div>
    );
  }
}

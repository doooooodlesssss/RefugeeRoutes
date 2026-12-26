import { Component, type ReactNode } from "react";

/** Shown instead of a blank page if the site's own code breaks. */
export class Broken extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="container waiting" role="alert">
        <h1>This page stopped working</h1>
        <p>It’s a fault in the site, not something you did. Saved answers and reports aren’t affected.</p>
        <a className="btn" href="./">Go back to the map</a>
      </main>
    );
  }
}

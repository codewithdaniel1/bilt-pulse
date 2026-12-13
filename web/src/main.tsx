import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { resetEverything } from './lib/reset';
import './styles.css';

/** If anything crashes, the reset is still one click away. */
class Recover extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="grid min-h-dvh place-items-center bg-paper p-6 text-ink">
        <div className="max-w-sm text-center">
          <p className="text-[17px] font-semibold">Something went wrong</p>
          <p className="mt-1.5 text-[13.5px] text-slate">Start over to clear everything and reload Pulse fresh.</p>
          <button type="button" onClick={() => void resetEverything()} className="mt-4 h-10 rounded-md bg-ink px-4 text-[14px] font-medium text-paper hover:bg-graphite">Start over</button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Recover><App /></Recover></StrictMode>);

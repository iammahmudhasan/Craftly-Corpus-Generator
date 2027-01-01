import React, { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { useBootScreen } from '../features/boot';
import { notePageError } from '../features/feedback/pageErrors';

interface Props {
  children: React.ReactNode;
  /** `page`: one section; the menu beside it still works. `app`: everything. `quiet`: a part without a place on the page. */
  part: 'page' | 'app' | 'quiet';
  /** Another value (the open section) starts afresh. */
  resetKey?: string;
}

const Broken: React.FC<{ whole: boolean; onAgain: () => void }> = ({ whole, onAgain }) => {
  useBootScreen(false);
  const button = 'inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl px-4 text-[13px] font-semibold';
  return (
    <div role="alert" className={`flex flex-col items-center justify-center bg-paper px-5 text-center ${whole ? 'min-h-dvh' : 'rounded-2xl border border-zinc-200 py-10'}`}>
      <p className="text-[15px] font-semibold text-black">Something went wrong here</p>
      <p className="mt-1 max-w-sm text-[13px] text-zinc-500">
        {whole ? 'Your work on the server is safe. Load the page again.' : 'Your work on the server is safe. Try again, or load the page again.'}
      </p>
      <p lang="bn" className="mt-1 max-w-sm text-[13px] text-zinc-500">এখানে একটা সমস্যা হয়েছে। সার্ভারে জমা হওয়া কাজ ঠিক আছে। পেজটা আবার লোড করুন।</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {!whole && (
          <button type="button" onClick={onAgain} className={`${button} border border-zinc-300 text-black`}>Try again</button>
        )}
        <button type="button" onClick={() => window.location.reload()} className={`${button} bg-ink text-white`}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Load again
        </button>
      </div>
    </div>
  );
};

const QUIET_RETRY_MS = 30_000;
const QuietRetry: React.FC<{ onAgain: () => void }> = ({ onAgain }) => {
  useEffect(() => {
    const timer = setTimeout(onAgain, QUIET_RETRY_MS);
    return () => clearTimeout(timer);
  }, [onAgain]);
  return null;
};

/** Without it, one fault while drawing leaves the whole workspace white (docs/decisions/0069). */
export class ErrorBoundary extends React.Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    notePageError(error);
  }

  componentDidUpdate(before: Props) {
    if (this.state.failed && before.resetKey !== this.props.resetKey) this.again();
  }

  again = () => this.setState({ failed: false });

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.part === 'quiet') return <QuietRetry onAgain={this.again} />;
    return <Broken whole={this.props.part === 'app'} onAgain={this.again} />;
  }
}

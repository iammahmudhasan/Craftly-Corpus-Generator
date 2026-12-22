import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { FIELD, PRIMARY } from '../../../components/formControls';
import { isWholeCode, readCode, showCode } from '../crypto/primitives';
import { keepBackup, newRecoveryCode, startOver, unlockWithCode, useKeyState } from '../crypto/session';
import { ChatDialog } from './chatUi';

const SECOND = 'h-11 w-full cursor-pointer rounded-lg border border-zinc-300 px-4 text-[14px] font-medium text-black hover:border-black disabled:opacity-50';
const TEXT = 'text-[14px] leading-relaxed text-zinc-700';

function useWork(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}
const Problem: React.FC<{ text: string | null }> = ({ text }) => (text ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{text}</p> : null);

const NewCode: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [code] = useState(newRecoveryCode);
  const [kept, setKept] = useState(false);
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useWork(onClose);
  const copy = () => navigator.clipboard?.writeText(showCode(code)).then(() => setCopied(true), () => undefined);
  return (
    <>
      <p className={TEXT}>Write this down or keep it in a password manager. It opens your messages on a new phone or browser. We do not have it and cannot send it to you.</p>
      <p aria-label="Recovery code" className="grid grid-cols-3 gap-2 rounded-xl bg-zinc-100 px-4 py-4 text-center font-mono text-[18px] font-semibold tracking-wider text-black">{showCode(code).split('-').map((part, i) => <span key={i}>{part}</span>)}</p>
      <button type="button" onClick={() => void copy()} className={`${SECOND} flex items-center justify-center gap-2`}><Copy className="h-4 w-4" aria-hidden="true" />{copied ? 'Copied' : 'Copy'}</button>
      <label className="flex cursor-pointer items-start gap-3 py-1 text-[14px] text-black">
        <input type="checkbox" checked={kept} onChange={(e) => setKept(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-black" />I have kept the code in a safe place.
      </label>
      <Problem text={error} />
      <button type="button" disabled={!kept || busy} onClick={() => void run(() => keepBackup(code))} className={PRIMARY}>{busy ? 'Saving…' : 'Done'}</button>
    </>
  );
};

const Unlock: React.FC<{ backup: boolean; onClose: () => void }> = ({ backup, onClose }) => {
  const [typed, setTyped] = useState('');
  const [lost, setLost] = useState(!backup);
  const { busy, error, run } = useWork(onClose);
  const code = readCode(typed);
  if (lost) {
    return (
      <>
        {!backup && <p className={TEXT}>No recovery code was saved for this account yet.</p>}
        <p className={TEXT}><strong className="font-semibold text-black">Your chats still open on another phone or browser?</strong> Open Chat there, press the lock at the top and choose New recovery code. Then type that code here.</p>
        <p className={TEXT}><strong className="font-semibold text-black">No other device?</strong> You can start again with new keys. You will not be able to read your earlier encrypted messages, and your colleagues see that your keys changed.</p>
        <Problem text={error} />
        <button type="button" onClick={() => setLost(false)} className={PRIMARY}>I have a code</button>
        <button type="button" disabled={busy} onClick={() => void run(startOver)} className={`${SECOND} text-red-700`}>{busy ? 'Making new keys…' : 'Start again without my old messages'}</button>
      </>
    );
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(() => unlockWithCode(code)); }}>
      <p className={TEXT}>Your messages are encrypted, and this device does not have your key yet. Type your recovery code.</p>
      <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Recovery code" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} className={`${FIELD} h-12 font-mono`} />
      <Problem text={error} />
      <button type="submit" disabled={busy || !isWholeCode(code)} className={PRIMARY}>{busy ? 'Unlocking…' : 'Unlock'}</button>
      <button type="button" onClick={() => setLost(true)} className={SECOND}>I do not have the code</button>
    </form>
  );
};

/** The lock at the top of the chats: the recovery code, unlocking a new device, and what the encryption means. */
export const KeysDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { status, backup } = useKeyState();
  const [making, setMaking] = useState(status === 'ready' && !backup);
  return (
    <ChatDialog title={status === 'locked' ? 'Unlock your chats' : making ? 'Your recovery code' : 'Chat encryption'} onClose={onClose}>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 pb-5 pt-1">
        {status === 'locked' ? (
          <Unlock backup={backup} onClose={onClose} />
        ) : making && status === 'ready' ? (
          <NewCode onClose={onClose} />
        ) : (
          <>
            <p className={TEXT}>Messages are locked on your device and open only on the devices of the people in the chat. The server keeps them locked and cannot read them.</p>
            <p className={TEXT}>The lock is post-quantum: ML-KEM-768 together with X25519, the pair Cloudflare and Signal use, and AES-256.</p>
            <p className={TEXT}>The server still knows who writes to whom and when, and the names of groups.</p>
            {status === 'ready' ? (
              <button type="button" onClick={() => setMaking(true)} className={SECOND}>New recovery code</button>
            ) : (
              <p className={TEXT}>{status === 'failed' ? 'Your chat keys could not be opened. Check your connection.' : 'Opening your chat keys…'}</p>
            )}
            {status === 'ready' && backup && <p className="text-[13px] text-zinc-600">A new code replaces the one you have.</p>}
          </>
        )}
      </div>
    </ChatDialog>
  );
};

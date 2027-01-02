import React from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { BigButton, Notice, SignInPage, SmallLine } from '../../../components/signIn/SignInPage';
import { SCOPE_TEXT } from '../connect.constants';
import { useConnectPage } from '../connect.controller';
import { hostOf } from '../connect.model';

interface ConnectPageProps {
  search: string;
  name: string;
  email: string | null;
  onSignOut: () => void;
}

const openWorkspace = () => window.location.assign('/');

/** "Connect Claude to Craftly?": the one place where an app gets access (docs/decisions/0086). */
export const ConnectPage: React.FC<ConnectPageProps> = ({ search, name, email, onSignOut }) => {
  const c = useConnectPage(search);
  const { offer } = c;

  if (c.goingTo) {
    return (
      <SignInPage title={`Back to ${offer?.app ?? 'the app'}`} intro="This page can be closed. If nothing happens, continue by hand.">
        <div className="space-y-3">
          <BigButton label="Continue" icon={ExternalLink} primary onClick={() => window.location.assign(c.goingTo!)} />
          <BigButton label="Open the workspace" onClick={openWorkspace} />
        </div>
      </SignInPage>
    );
  }
  if (!offer) {
    return (
      <SignInPage title="Connect an app">
        {c.error ? (
          <div className="space-y-5">
            <Notice kind="error">{c.error}</Notice>
            {c.query && <BigButton label="Try again" primary onClick={() => void c.load()} />}
            <BigButton label="Open the workspace" onClick={openWorkspace} />
          </div>
        ) : (
          <p role="status" className="flex items-center gap-2.5 text-[15px] text-zinc-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Loading…</p>
        )}
      </SignInPage>
    );
  }
  return (
    <SignInPage
      title={`Connect ${offer.app} to Craftly?`}
      intro={<>You are signed in as <strong className="font-semibold text-black">{name}</strong>{email && <span className="break-words"> ({email})</span>}.</>}
    >
      <fieldset disabled={c.busy}>
        <legend className="text-[15px] font-semibold">{offer.app} may</legend>
        <div className="mt-2 divide-y divide-zinc-200 rounded-xl border border-zinc-300">
          {offer.scopes.map((scope) => (
            <label key={scope} className={`flex items-start gap-3.5 p-4 ${scope === 'workspace:read' ? '' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-ink"
                checked={c.chosen.includes(scope)}
                disabled={scope === 'workspace:read'}
                onChange={() => c.toggle(scope)}
              />
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold">{SCOPE_TEXT[scope].title}</span>
                <span className="mt-0.5 block text-[14px] leading-snug text-zinc-600">{SCOPE_TEXT[scope].text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-4 text-[14px] leading-relaxed text-zinc-600">
        What it reads here goes to {offer.onComputer ? 'the service behind that app' : `${offer.app}`}. It never gets your password, chats, meetings or files.
        It ends after {offer.days} days, or whenever you disconnect it under Account Profile.
      </p>
      <p className="mt-3 text-[14px] font-semibold leading-relaxed">
        {offer.onComputer
          ? `This app runs on this computer and calls itself “${offer.app}”. Craftly cannot check who made it. Allow it only if you started this yourself just now.`
          : `Allow it only if you started this yourself in ${offer.app} just now. You go back to ${hostOf(c.query!.redirect)}.`}
      </p>
      {c.error && <div className="mt-4"><Notice kind="error">{c.error}</Notice></div>}
      <div className="mt-5 space-y-3">
        <BigButton label="Allow" primary busy={c.busy} onClick={() => void c.allow()} />
        <BigButton label="Cancel" disabled={c.busy} onClick={c.refuse} />
      </div>
      <div className="mt-3"><SmallLine text="Not you?" label="Sign out" disabled={c.busy} onClick={onSignOut} /></div>
    </SignInPage>
  );
};

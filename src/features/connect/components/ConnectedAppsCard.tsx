import React, { useState } from 'react';
import { Globe, Plug, Terminal } from 'lucide-react';
import { dateOf, dayOf } from '../../../lib/days';
import { useConnectedApps } from '../connect.controller';
import { scopeLine } from '../connect.model';
import { ConnectSteps } from './ConnectSteps';

const BUTTON = 'h-9 shrink-0 cursor-pointer rounded-lg border border-zinc-200 bg-white px-3 text-[12px] font-semibold text-black transition-colors hover:border-black disabled:cursor-default disabled:opacity-40';
const ICON = { known: Plug, computer: Terminal, website: Globe };
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** Account Profile: the assistants that may work for the member, what they did lately, and how to add one. */
export const ConnectedAppsCard: React.FC = () => {
  const c = useConnectedApps();
  const [guide, setGuide] = useState(false);

  return (
    <section aria-labelledby="connected-apps" className="mt-6">
      <h2 id="connected-apps" className="mb-3.5 text-xs font-bold tracking-tight text-black">Connected Apps</h2>
      <div className="rounded-xl border border-zinc-200 bg-white">
        {!c.apps ? (
          <p className="p-4 text-xs text-zinc-500">{c.busy ? 'Loading…' : 'The list could not be loaded.'}</p>
        ) : c.apps.length ? (
          <ul className="divide-y divide-zinc-100">
            {c.apps.map((a) => {
              const Icon = ICON[a.place];
              return (
                <li key={a.id} className="flex items-start gap-3.5 p-4">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-zinc-700" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[13px] font-bold text-black">{a.app}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">{scopeLine(a.scopes)}. Connected {dayOf(a.connectedAt)}, last used {dayOf(a.usedAt)}, ends {dateOf(a.endsAt)}.</p>
                    {a.done.length > 0 && (
                      <ul aria-label={`What ${a.app} did lately`} className="mt-2 space-y-0.5 text-xs text-zinc-700">
                        {a.done.map((d) => <li key={`${d.what} ${d.at}`}>{d.what}, {dayOf(d.at)} at {clock(d.at)}</li>)}
                      </ul>
                    )}
                  </div>
                  <button type="button" className={BUTTON} disabled={c.busy !== null} onClick={() => void c.disconnect(a.id)} aria-label={`Disconnect ${a.app}`}>
                    {c.busy === a.id ? 'Disconnecting…' : 'Disconnect'}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="p-4 text-xs leading-relaxed text-zinc-500">No app is connected. Connect Claude, ChatGPT or any other assistant, and you can say &ldquo;Mark my attendance for today&rdquo; there.</p>
        )}
        <div className="border-t border-zinc-100 p-4">
          <button type="button" className={BUTTON} aria-expanded={guide} aria-controls="connect-steps" onClick={() => setGuide((on) => !on)}>{guide ? 'Hide the steps' : 'Connect an app'}</button>
          {guide && <div id="connect-steps" className="mt-3"><ConnectSteps /></div>}
        </div>
      </div>
      {c.error && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {c.error} <button type="button" onClick={() => void c.load()} className="cursor-pointer font-medium underline">Try again</button>
        </p>
      )}
    </section>
  );
};

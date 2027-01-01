import React, { useState } from 'react';
import { Laptop, Smartphone } from 'lucide-react';
import { ModalBox } from '../../../components/ModalBox';
import { PRIMARY, TEXT_BUTTON } from '../../../components/formControls';
import { deviceLine } from '../devices.model';
import { useMyDevices } from '../devices.controller';

const BUTTON = 'h-9 shrink-0 cursor-pointer rounded-lg border border-zinc-200 bg-white px-3 text-[12px] font-semibold text-black transition-colors hover:border-black disabled:cursor-default disabled:opacity-40';

/** Account Profile: where the account is signed in, and out of all of them with one button. */
export const DevicesCard: React.FC<{ onSignOut: () => void | Promise<void> }> = ({ onSignOut }) => {
  const d = useMyDevices();
  const [asking, setAsking] = useState(false);
  const others = d.devices?.filter((x) => !x.thisOne).length ?? 0;
  const everywhere = async (hereToo: boolean) => {
    if (!(await d.signOut(null))) return;
    setAsking(false);
    if (hereToo) await onSignOut();
  };

  return (
    <section aria-labelledby="my-devices" className="mt-6">
      <h2 id="my-devices" className="mb-3.5 text-xs font-bold tracking-tight text-black">My Devices</h2>
      <div className="rounded-xl border border-zinc-200 bg-white">
        {d.devices ? (
          <ul className="divide-y divide-zinc-100">
            {d.devices.map((x) => {
              const Icon = x.phone ? Smartphone : Laptop;
              return (
                <li key={x.id} className="flex items-center gap-3.5 p-4">
                  <Icon className="h-4 w-4 shrink-0 text-zinc-700" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-bold text-black">
                      {x.name}
                      {x.thisOne && <span className="ml-2 inline-block rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] font-semibold text-black">This device</span>}
                    </p>
                    <p className={`mt-0.5 text-xs leading-relaxed ${x.codeEntered ? 'text-zinc-500' : 'text-amber-800'}`}>{deviceLine(x)}</p>
                  </div>
                  {!x.thisOne && (
                    <button type="button" className={BUTTON} disabled={d.busy !== null} onClick={() => void d.signOut(x.id)} aria-label={`Sign out ${x.name}`}>
                      {d.busy === x.id ? 'Signing out…' : 'Sign out'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="p-4 text-xs text-zinc-500">{d.busy ? 'Loading…' : 'The list could not be loaded.'}</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 p-4">
          <p className="min-w-0 flex-1 basis-52 text-xs leading-relaxed text-zinc-500">See a device you do not know? Sign out everywhere, then change your password with &ldquo;Forgot password?&rdquo; on the sign-in page.</p>
          <button type="button" className={BUTTON} disabled={d.busy !== null || !d.devices} onClick={() => setAsking(true)}>Sign out everywhere</button>
        </div>
      </div>
      {d.error && !asking && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {d.error} <button type="button" onClick={() => void d.load()} className="cursor-pointer font-medium underline">Try again</button>
        </p>
      )}

      {asking && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-shade/50 sm:items-center sm:p-6" onClick={(e) => e.target === e.currentTarget && setAsking(false)}>
          <ModalBox onEscape={() => setAsking(false)} aria-labelledby="sign-out-everywhere" className="w-full max-w-[420px] rounded-t-2xl bg-white p-6 sm:rounded-2xl">
            <h3 id="sign-out-everywhere" className="text-[17px] font-bold text-black">Sign out everywhere?</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-zinc-700">
              {others ? 'Every other device is signed out at once and gets no more notifications.' : 'You are signed in on this device only.'} Uploads through an API key are not affected.
            </p>
            {d.error && <p role="alert" className="mt-3 text-[13px] text-red-600">{d.error}</p>}
            {others > 0 && <button type="button" className={`${PRIMARY} mt-5`} disabled={d.busy !== null} onClick={() => void everywhere(false)}>Sign out the other devices</button>}
            <button type="button" className={`${BUTTON} mt-3 !h-12 w-full !rounded-xl !text-sm`} disabled={d.busy !== null} onClick={() => void everywhere(true)}>{others ? 'Sign out this one too' : 'Sign out this device'}</button>
            <div className="mt-2 text-center"><button type="button" className={TEXT_BUTTON} onClick={() => setAsking(false)}>Cancel</button></div>
          </ModalBox>
        </div>
      )}
    </section>
  );
};

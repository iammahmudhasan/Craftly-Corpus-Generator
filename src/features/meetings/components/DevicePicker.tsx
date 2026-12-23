import React, { useState } from 'react';
import { choose, chosen, useDevices } from '../room/devices';

const KINDS = [
  { kind: 'audioinput', label: 'Microphone' },
  { kind: 'audiooutput', label: 'Loudspeaker' },
  { kind: 'videoinput', label: 'Camera' },
] as const;

/** Which microphone, loudspeaker and camera to use. Phones choose by themselves. */
export const DevicePicker: React.FC<{ dark?: boolean; onChange: (kind: MediaDeviceKind) => void }> = ({ dark, onChange }) => {
  const { list } = useDevices();
  const [, redraw] = useState(0);
  if (/Android|iPhone|iPad/i.test(navigator.userAgent)) return null;
  return (
    <div className="space-y-3">
      {KINDS.map(({ kind, label }) => {
        const options = list.filter((d) => d.kind === kind);
        if (options.length < 2) return null;
        return (
          <label key={kind} className={`block space-y-1 text-[13px] font-medium ${dark ? 'text-zinc-300' : 'text-black'}`}>
            <span>{label}</span>
            <select
              value={options.some((d) => d.deviceId === chosen(kind)) ? chosen(kind) : options[0].deviceId}
              onChange={(e) => {
                choose(kind, e.target.value);
                redraw((n) => n + 1);
                onChange(kind);
              }}
              className={`h-10 w-full cursor-pointer rounded-lg border px-3 text-[13.5px] ${dark ? 'border-zinc-600 bg-zinc-800 text-white' : 'border-zinc-300 bg-white text-black'}`}
            >
              {options.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
            </select>
          </label>
        );
      })}
    </div>
  );
};

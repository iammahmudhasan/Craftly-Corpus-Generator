import React, { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { PRIMARY } from '../../../components/formControls';
import type { Place } from '../crypto/extra';
import { ChatDialog } from './chatUi';

/** 1: refused, 2: no signal, 3: too slow. */
const WHY: Record<number, string> = {
  1: 'This site may not see your location. Allow it in the settings of your browser for this page, then try again.',
  2: 'Your device does not know where it is. Turn location on and try again.',
  3: 'That took too long. Go near a window and try again.',
};
const cut = (n: number) => Number(n.toFixed(6));

/** Where somebody is now, sent once. Nothing is read before they open this, and nothing follows them afterwards. */
export const LocationDialog: React.FC<{ onClose: () => void; onSend: (place: Place) => void }> = ({ onClose, onSend }) => {
  const [place, setPlace] = useState<Place | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    if (!navigator.geolocation) return setError('This browser cannot tell a location.');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => live && setPlace({ lat: cut(coords.latitude), lng: cut(coords.longitude), accuracy: Math.round(coords.accuracy) }),
      (err) => live && setError(WHY[err.code] ?? err.message),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 }
    );
    return () => {
      live = false;
    };
  }, [tries]);
  return (
    <ChatDialog title="Send your location" onClose={onClose}>
      <div className="space-y-4 px-5 pb-5 pt-1">
        <div className="flex items-center gap-4 rounded-2xl bg-zinc-100 p-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink text-white"><MapPin className={`h-6 w-6 ${!place && !error ? 'animate-pulse motion-reduce:animate-none' : ''}`} aria-hidden="true" /></span>
          <p role={error ? 'alert' : 'status'} className="text-[14px] leading-relaxed text-black">{error ?? (place ? `Found, to within ${place.accuracy ?? 0} m` : 'Looking for your location…')}</p>
        </div>
        <p className="text-[13px] leading-relaxed text-zinc-600">Only the people in this chat see it. It is sent once and does not follow you.</p>
        {error ? <button type="button" onClick={() => setTries((n) => n + 1)} className={PRIMARY}>Try again</button> : <button type="button" disabled={!place} onClick={() => place && onSend(place)} className={PRIMARY}>Send this location</button>}
      </div>
    </ChatDialog>
  );
};

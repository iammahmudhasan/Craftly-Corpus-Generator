import React, { useEffect, useRef, useState } from 'react';
import { TURNSTILE_SITE_KEY } from '../captcha.constants';
import { loadTurnstile, type TurnstileApi } from '../captcha.service';

interface TurnstileWidgetProps {
  /** Receives a fresh token, or null when it expires or fails. */
  onToken: (token: string | null) => void;
  /** Change this number to get a new token (each token works once). */
  resetSignal: number;
}

/** Cloudflare's bot check. Usually passes on its own; sometimes asks for one tap. */
export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({ onToken, resetSignal }) => {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<TurnstileApi | null>(null);
  const widgetId = useRef<string | null>(null);
  const tokenCb = useRef(onToken);
  tokenCb.current = onToken;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadTurnstile()
      .then((t) => {
        if (cancelled || !box.current) return;
        api.current = t;
        widgetId.current = t.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          size: 'flexible',
          theme: 'light',
          callback: (token: string) => tokenCb.current(token),
          'expired-callback': () => tokenCb.current(null),
          'error-callback': () => tokenCb.current(null),
        });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (api.current && widgetId.current) api.current.remove(widgetId.current);
      widgetId.current = null;
    };
  }, []);

  useEffect(() => {
    if (resetSignal > 0 && api.current && widgetId.current) {
      tokenCb.current(null);
      api.current.reset(widgetId.current);
    }
  }, [resetSignal]);

  return (
    <div>
      <div ref={box} className={failed ? '' : 'min-h-[65px]'} />
      {failed && (
        <p className="mt-1 text-[11px] text-red-600">The security check could not load. Check your connection and reload the page.</p>
      )}
    </div>
  );
};

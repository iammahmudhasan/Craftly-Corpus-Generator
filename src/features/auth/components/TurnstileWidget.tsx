import React, { useEffect, useRef, useState } from 'react';
import { TURNSTILE_SITE_KEY } from '../captcha.constants';
import { loadTurnstile, type TurnstileApi } from '../captcha.service';

interface TurnstileWidgetProps {
  /** Receives a fresh token, or null when it expires or fails. */
  onToken: (token: string | null) => void;
  /** Change this number to get a new token (each token works once). */
  resetSignal: number;
}

const MAX_REBUILDS = 3;

/** Cloudflare's bot check. Usually passes on its own and shows nothing; sometimes asks for one tap. */
export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({ onToken, resetSignal }) => {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<TurnstileApi | null>(null);
  const widgetId = useRef<string | null>(null);
  const tokenCb = useRef(onToken);
  tokenCb.current = onToken;
  const [failed, setFailed] = useState(false);
  /** A new number builds the check again from nothing. */
  const [build, setBuild] = useState(0);
  const tries = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // On a weak connection the frame can break; building it again usually helps, "reset" does not.
    const retry = () => {
      if (cancelled || timer) return;
      tokenCb.current(null);
      if (tries.current >= MAX_REBUILDS) return setFailed(true);
      tries.current += 1;
      timer = setTimeout(() => setBuild((n) => n + 1), 1500 * tries.current);
    };
    loadTurnstile()
      .then((t) => {
        if (cancelled || !box.current) return;
        api.current = t;
        widgetId.current = t.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          size: 'flexible',
          theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
          appearance: 'interaction-only',
          callback: (token: string) => {
            tries.current = 0;
            setFailed(false);
            tokenCb.current(token);
          },
          'expired-callback': () => tokenCb.current(null),
          'error-callback': () => {
            retry();
            return true;
          },
        });
      })
      .catch(retry);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (api.current && widgetId.current) api.current.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [build]);

  // Each token works once: after a try the check starts again as a fresh frame.
  useEffect(() => {
    if (resetSignal === 0) return;
    tokenCb.current(null);
    setBuild((n) => n + 1);
  }, [resetSignal]);

  const again = () => {
    tries.current = 0;
    setFailed(false);
    setBuild((n) => n + 1);
  };

  return (
    <div>
      <div ref={box} />
      {failed && (
        <p role="alert" className="text-[14px] text-red-700">
          The security check could not load. Check your connection, then{' '}
          <button type="button" onClick={again} className="cursor-pointer font-semibold underline">try again</button>.
        </p>
      )}
    </div>
  );
};

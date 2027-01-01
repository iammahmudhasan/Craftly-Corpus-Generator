import React, { useEffect, useState } from 'react';
import { onConfirmNeeded } from '../lib/confirmIdentity';
import { ConfirmDialog } from '../pages';

/** Shows "Confirm that it is you" when the server asks for it, over whatever page is open. */
export const ConfirmHost: React.FC = () => {
  const [answer, setAnswer] = useState<((token: string | null) => void) | null>(null);
  useEffect(
    () =>
      onConfirmNeeded(
        () =>
          new Promise<string | null>((resolve) => {
            setAnswer(() => (token: string | null) => {
              setAnswer(null);
              resolve(token);
            });
          })
      ),
    []
  );
  // Signed out while the question is open: nobody is left to answer it.
  useEffect(() => () => answer?.(null), [answer]);
  return answer && <ConfirmDialog onDone={answer} />;
};

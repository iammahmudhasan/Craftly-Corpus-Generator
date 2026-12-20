import React from 'react';
import { BellRing } from 'lucide-react';
import { usePromptNotifyPermission } from '../promptNotify.controller';
import { usePromptPush } from '../promptPush.controller';
import { PromptNotifyToggle } from './PromptNotifyToggle';

/**
 * Top of the Notifications page: the one place to allow phone/laptop alerts for new prompt
 * versions. Granting permission also turns on Web Push, so alerts arrive with the site closed.
 */
export const PromptNotifyCard: React.FC = () => {
  const notify = usePromptNotifyPermission();
  const push = usePromptPush(notify.permission, false);
  const allow = async () => {
    if ((await notify.enable()) === 'granted') await push.enable();
  };
  const needsAction = notify.permission === 'default';

  return (
    <section
      aria-label="Prompt update alerts"
      className={`rounded-2xl border px-4 py-4 sm:px-5 ${
        needsAction ? 'border-black bg-white shadow-sm' : 'border-zinc-200 bg-zinc-50/70'
      }`}
    >
      <div className="mb-3 flex items-center gap-2">
        <BellRing className="h-4 w-4 text-black" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold text-black">Prompt update alerts</h2>
      </div>
      <PromptNotifyToggle permission={notify.permission} onEnable={() => void allow()} push={push} />
    </section>
  );
};

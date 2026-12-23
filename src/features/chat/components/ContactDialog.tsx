import React, { useState } from 'react';
import { PRIMARY } from '../../../components/formControls';
import type { ChatPerson } from '../chat.types';
import { MAX_CONTACTS, type Contact } from '../crypto/extra';
import { ChatDialog } from './chatUi';
import { PeoplePicker } from './PeoplePicker';

/** Introduces colleagues to the others in the chat. */
export const ContactDialog: React.FC<{ onClose: () => void; onSend: (contacts: Contact[]) => void }> = ({ onClose, onSend }) => {
  const [picked, setPicked] = useState<ChatPerson[]>([]);
  const toggle = (p: ChatPerson) => setPicked((all) => (all.some((x) => x.id === p.id) ? all.filter((x) => x.id !== p.id) : [...all, p].slice(0, MAX_CONTACTS)));
  return (
    <ChatDialog title="Send a contact" onClose={onClose}>
      <PeoplePicker picked={picked} onTap={toggle} />
      <div className="shrink-0 border-t border-zinc-100 p-4"><button type="button" disabled={!picked.length} onClick={() => onSend(picked.map(({ id, name, title }) => ({ id, name, title })))} className={PRIMARY}>{picked.length > 1 ? `Send ${picked.length} contacts` : 'Send the contact'}</button></div>
    </ChatDialog>
  );
};

import React from 'react';
import type { ChatEntry, ChatPerson, ShownMessage } from '../chat.types';
import type { ChatSelf } from '../chatThread.controller';
import type { MessageExtra } from '../crypto/extra';
import type { Tool } from './AttachSheet';
import { CatalogDialog } from './CatalogDialog';
import { ContactDialog } from './ContactDialog';
import { EventDialog } from './EventDialog';
import { ForwardDialog } from './ForwardDialog';
import { DeleteDialog, InfoDialog, PinDialog, ReactionsDialog, VotesDialog } from './MessageDialogs';
import { LocationDialog } from './LocationDialog';
import { PollDialog } from './PollDialog';
import { QuickReplies } from './QuickReplies';

export type ThreadDialog = { kind: Tool } | { kind: 'reactions' | 'votes' | 'info' | 'pin' | 'forward' | 'delete'; message: ShownMessage };

interface ThreadDialogsProps {
  dialog: ThreadDialog;
  people: ChatPerson[];
  self: ChatSelf;
  chats: ChatEntry[];
  onClose: () => void;
  onOpenChat: (key: string) => void;
  onPin: (id: string, days: number) => void;
  onDelete: (id: string) => void;
  onTakeBack: (message: ShownMessage, emoji: string) => void;
  /** Sends a card. */
  onCard: (text: string, extra: MessageExtra) => void;
  /** Puts a text into the message field. */
  onText: (text: string) => void;
}

/** What opens over the chat from a message or the message field. */
export const ThreadDialogs: React.FC<ThreadDialogsProps> = ({ dialog, people, self, chats, onClose, onOpenChat, onPin, onDelete, onTakeBack, onCard, onText }) => {
  const done = (run: () => void) => () => {
    onClose();
    run();
  };
  const card = (text: string, extra: MessageExtra) => done(() => onCard(text, extra))();
  if (!('message' in dialog)) {
    switch (dialog.kind) {
      case 'poll':
        return <PollDialog onClose={onClose} onSend={(question, poll) => card(question, { poll })} />;
      case 'event':
        return <EventDialog onClose={onClose} onSend={(title, event) => card(title, { event })} />;
      case 'location':
        return <LocationDialog onClose={onClose} onSend={(place) => card(`Location: ${place.lat}, ${place.lng}`, { place })} />;
      case 'contact':
        return <ContactDialog onClose={onClose} onSend={(contacts) => card(contacts.map((c) => c.name).join(', '), { contacts })} />;
      case 'catalog':
        return <CatalogDialog onClose={onClose} onSend={(item) => card(item.name, { item })} />;
      case 'quick':
        return <QuickReplies userId={self.id} onClose={onClose} onPick={(text) => done(() => onText(text))()} />;
    }
  }
  const { message } = dialog;
  switch (dialog.kind) {
    case 'reactions':
      return <ReactionsDialog message={message} people={people} userId={self.id} onClose={onClose} onRemove={(emoji) => done(() => onTakeBack(message, emoji))()} />;
    case 'votes':
      return <VotesDialog message={message} people={people} userId={self.id} onClose={onClose} />;
    case 'info':
      return <InfoDialog message={message} onClose={onClose} />;
    case 'pin':
      return <PinDialog onClose={onClose} onPin={(days) => done(() => onPin(message.id, days))()} />;
    case 'delete':
      return <DeleteDialog message={message} own={message.sender_id === self.id} onClose={onClose} onDelete={done(() => onDelete(message.id))} />;
    case 'forward':
      return <ForwardDialog message={message} chats={chats} self={self} onClose={onClose} onDone={(key) => done(() => key && onOpenChat(key))()} />;
  }
};

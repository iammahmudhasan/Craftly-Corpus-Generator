import React from 'react';
import type { ChatEntry, ChatPerson, ShownMessage } from '../chat.types';
import type { ChatSelf } from '../chatThread.controller';
import type { Poll } from '../crypto/extra';
import { ForwardDialog } from './ForwardDialog';
import { DeleteDialog, InfoDialog, PinDialog, ReactionsDialog, VotesDialog } from './MessageDialogs';
import { PollDialog } from './PollDialog';

export type ThreadDialog = { kind: 'poll' } | { kind: 'reactions' | 'votes' | 'info' | 'pin' | 'forward' | 'delete'; message: ShownMessage };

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
  onPoll: (question: string, poll: Poll) => void;
}

/** What opens over the chat from a message or the message field. */
export const ThreadDialogs: React.FC<ThreadDialogsProps> = ({ dialog, people, self, chats, onClose, onOpenChat, onPin, onDelete, onTakeBack, onPoll }) => {
  const done = (run: () => void) => () => {
    onClose();
    run();
  };
  if (dialog.kind === 'poll') return <PollDialog onClose={onClose} onSend={(question, poll) => done(() => onPoll(question, poll))()} />;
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

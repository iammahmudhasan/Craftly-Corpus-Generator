import React, { useEffect } from 'react';
import { holdAppReload } from '../features/appUpdate';
import { CallCenter, useChatKeys, useInCall } from '../features/chat';
import { MeetingCenter, useInMeeting } from '../features/meetings';

/** On every page of the open workspace: the chat keys of this person, calls, and the meeting they are in. */
export const LiveCenter: React.FC<{ userId: string }> = ({ userId }) => {
  useChatKeys(userId);
  // A new release reloads a page in the background; not one with a call or a meeting going on.
  const talking = [useInCall(), useInMeeting()].some(Boolean);
  useEffect(() => {
    if (!talking) return;
    holdAppReload(true);
    return () => holdAppReload(false);
  }, [talking]);
  return (
    <>
      <CallCenter userId={userId} />
      <MeetingCenter userId={userId} />
    </>
  );
};

import React from 'react';
import { ConductCard } from '../features/conduct';
import { AccountProfileSection } from './AccountProfileSection';

export const AccountPage: React.FC<React.ComponentProps<typeof AccountProfileSection>> = (props) => (
  <>
    <AccountProfileSection {...props} />
    <ConductCard />
  </>
);

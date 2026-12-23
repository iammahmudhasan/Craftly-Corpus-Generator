import React from 'react';
import { CliAccessSection } from '../features/cli';
import { CliAccessCard } from './CliAccessCard';

export const DeveloperPage: React.FC<{ isAdmin: boolean }> = ({ isAdmin }) => (
  <CliAccessSection isAdmin={isAdmin}>
    <CliAccessCard />
  </CliAccessSection>
);

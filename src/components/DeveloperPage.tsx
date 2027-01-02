import React from 'react';
import { CliAccessSection } from '../features/cli';
import { ConnectSteps } from '../features/connect';
import { CliAccessCard } from './CliAccessCard';

export const DeveloperPage: React.FC<{ isAdmin: boolean }> = ({ isAdmin }) => (
  <CliAccessSection isAdmin={isAdmin}>
    <CliAccessCard />
    <section aria-labelledby="connect-assistant" className="rounded-2xl border border-zinc-200 bg-white px-5 py-5 sm:px-6">
      <h2 id="connect-assistant" className="text-[15px] font-semibold text-black">Claude and ChatGPT</h2>
      <p className="mb-2 mt-1 text-[13px] leading-relaxed text-zinc-600">
        Connect an assistant and it can mark your attendance, submit work or ask for leave when you tell it to. No key is needed. Your connected apps are on the page Account Profile.
      </p>
      <ConnectSteps />
    </section>
  </CliAccessSection>
);

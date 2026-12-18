import React from 'react';

interface CliAccessSectionProps {
  isAdmin: boolean;
  /** The key manager (admin or contributor view), composed by the app. */
  children: React.ReactNode;
}

/** API & CLI page: key management and command-line guides, apart from the Training page. */
export const CliAccessSection: React.FC<CliAccessSectionProps> = ({ isAdmin, children }) => (
  <div className={`min-w-0 space-y-6 ${isAdmin ? '' : 'mx-auto w-full max-w-[880px]'}`}>
    <header>
      <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black">API &amp; CLI</h1>
      <p className="mt-1 text-[14px] text-zinc-500">
        {isAdmin
          ? 'Admin and upload-only keys, agent setup and command-line runbooks.'
          : 'Create a key, then upload R12 archives and coding tasks from your terminal.'}
      </p>
    </header>
    {children}
  </div>
);

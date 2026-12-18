import React from 'react';

/** Full-screen loader; same markup as the one index.html shows before the app loads (styles live there). */
export const BootScreen: React.FC<{ label?: string }> = ({ label = 'Loading workspace' }) => (
  <div className="cl-boot" role="status" aria-live="polite">
    <div className="cl-boot__mark">
      <span className="cl-boot__halo" />
      <span className="cl-boot__ring" />
      <span className="cl-boot__tile">
        <img src="/craftly-logo.png" alt="" />
      </span>
    </div>
    <div className="cl-boot__meta">
      <div className="cl-boot__track" />
      <span className="cl-boot__label">{label}</span>
    </div>
  </div>
);

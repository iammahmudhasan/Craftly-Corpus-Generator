import React from 'react';
import { useAuth } from '../context/AuthContext';
import { AlertTriangle, Database } from 'lucide-react';

interface ConfigBannerProps {
  onOpenSchemaModal: () => void;
}

export const ConfigBanner: React.FC<ConfigBannerProps> = ({ onOpenSchemaModal }) => {
  const { isConfigured } = useAuth();

  if (isConfigured) return null;

  return (
    <div className="w-full bg-gradient-to-r from-amber-500/10 via-amber-500/15 to-amber-500/10 border-b border-amber-500/30 px-4 py-3">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-200">
        <div className="flex items-center space-x-2.5">
          <div className="p-1 rounded-md bg-amber-500/20 text-amber-400">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-amber-300 mr-2">Environment Setup:</span>
            <span>
              Supabase project credentials are missing from <code className="bg-zinc-900/80 px-1.5 py-0.5 rounded text-amber-300 font-mono">.env</code>.
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={onOpenSchemaModal}
            className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-lg bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 transition-colors shadow-sm"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Copy SQL Schema & Setup</span>
          </button>
        </div>
      </div>
    </div>
  );
};

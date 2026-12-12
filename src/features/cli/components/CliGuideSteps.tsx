import React from 'react';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';
import type { CliGuideStep } from '../cli.types';

interface CliGuideStepsProps {
  items: CliGuideStep[];
  copiedTarget: string | null;
  onCopySnippet: (target: string, text: string) => void;
}

/** Render numbered CLI/API command snippets with copy buttons. */
export const CliGuideSteps: React.FC<CliGuideStepsProps> = ({
  items,
  copiedTarget,
  onCopySnippet,
}) => (
  <div className="space-y-3">
    {items.map((step) => (
      <div
        key={step.id}
        className="p-4 rounded-lg bg-white border border-zinc-200 space-y-2.5 min-w-0"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start space-x-2.5 min-w-0">
            <span className="w-5 h-5 rounded bg-black text-white text-[11px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5">
              {step.num}
            </span>
            <div className="min-w-0">
              <h4 className="text-xs font-bold text-black">{step.title}</h4>
              <p className="text-xs text-zinc-600 mt-0.5">{step.description}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onCopySnippet(step.id, step.code)}
            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors whitespace-nowrap shrink-0"
          >
            {copiedTarget === step.id ? (
              <>
                <Check className="w-3 h-3 text-black" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-black" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
          {step.code}
        </pre>
      </div>
    ))}
  </div>
);

interface CliCollapsibleSectionProps {
  title: string;
  icon?: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

/** Accessible collapsible panel used across Admin CLI documentation sections. */
export const CliCollapsibleSection: React.FC<CliCollapsibleSectionProps> = ({
  title,
  icon,
  isOpen,
  onToggle,
  children,
}) => (
  <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      className="w-full px-4 py-3 flex items-center justify-between text-left bg-[#FAFAFA] hover:bg-zinc-100/70 transition-colors"
    >
      <div className="flex items-center space-x-2">
        {isOpen ? (
          <ChevronDown className="w-4 h-4 text-black shrink-0" />
        ) : (
          <ChevronRight className="w-4 h-4 text-black shrink-0" />
        )}
        {icon}
        <span className="text-xs font-bold text-black">{title}</span>
      </div>
      <span className="text-[10px] font-mono text-zinc-500 uppercase">
        {isOpen ? 'Hide' : 'Show'}
      </span>
    </button>

    {isOpen && (
      <div className="p-4 border-t border-zinc-200 space-y-4">
        {children}
      </div>
    )}
  </div>
);

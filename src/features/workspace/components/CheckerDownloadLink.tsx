import { FileCheck2 } from 'lucide-react';

const CHECKER_FILENAME = 'corpus_check.py';

/** The program an AI runs on a finished ZIP (section O10 of the prompt); attached to the chat beside the prompt. */
export function CheckerDownloadLink({ className = '' }: { className?: string }) {
  return (
    <a
      href={`/${CHECKER_FILENAME}`}
      download={CHECKER_FILENAME}
      title="Attach it to your AI chat together with the prompt. It checks the ZIP before you upload."
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-black transition-colors hover:border-black hover:bg-paper ${className}`}
    >
      <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Checker (.py)</span>
    </a>
  );
}

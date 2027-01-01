import React, { useRef, useState } from 'react';
import { BookOpen, FileText } from 'lucide-react';
import { Banner, Empty, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import type { DepartmentId } from '../../../types/database';
import { PositionHandbook } from '../../handbooks';
import { useAction } from '../../people';
import { DEPARTMENT_IDS } from '../departments.constants';
import { useHandbook } from '../departments.controller';
import { fileSize, handbookProblem, unitLabel } from '../departments.model';
import { handbookLink, uploadHandbook } from '../departments.service';

interface HandbookPaneProps {
  /** The department whose page this is. */
  department: DepartmentId;
  manages: boolean;
  userId: string;
  seesAll: boolean;
  leads: string | null;
}

/**
 * The handbooks of the page's department. A chief or head also reads those of the other departments and
 * chooses here (docs/decisions/0065); a CEO opens the page of a department instead.
 */
export const HandbookPane: React.FC<HandbookPaneProps> = ({ department, manages, userId, seesAll, leads }) => {
  const [chosen, setChosen] = useState<DepartmentId>(department);
  const shown = leads && !seesAll ? chosen : department;
  return (
    <div className="space-y-4">
      {leads && !seesAll && (
        <div role="group" aria-label="Handbooks of a department" className="flex flex-wrap gap-2">
          {DEPARTMENT_IDS.map((key) => (
            <button key={key} type="button" aria-pressed={shown === key} onClick={() => setChosen(key)} className={`h-10 cursor-pointer rounded-full border px-4 text-[13px] font-medium ${shown === key ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-zinc-700 hover:border-black'}`}>
              {unitLabel(key)}
            </button>
          ))}
        </div>
      )}
      <DepartmentBooks key={shown} department={shown} manages={manages && shown === department} userId={userId} seesAll={seesAll} leads={leads} />
    </div>
  );
};

/** The books of the positions (docs/decisions/0049), then one PDF for the whole department. */
const DepartmentBooks: React.FC<HandbookPaneProps> = ({ department, manages, userId, seesAll, leads }) => {
  const { data: book, error, reload } = useHandbook(department);
  const input = useRef<HTMLInputElement>(null);
  const action = useAction();

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const problem = handbookProblem(file);
    if (problem) action.setError(problem);
    else if (await action.run(() => uploadHandbook(department, `${unitLabel(department)} handbook`, userId, file))) await reload();
  };
  const open = () =>
    void action.run(async () => {
      const link = document.createElement('a');
      link.href = await handbookLink(book!);
      link.rel = 'noopener';
      link.click();
    });

  return (
    <div className="space-y-3">
      <PositionHandbook department={department} userId={userId} seesAll={seesAll} leads={leads} />
      <h2 className="pt-4 text-[15px] font-semibold text-black">Department handbook</h2>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="Handbook PDF" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      <Banner banner={action.error ?? error ? { kind: 'err', text: (action.error ?? error)! } : null} />
      {book ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <FileText className="h-6 w-6 shrink-0 text-zinc-600" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-black">{book.filename}</p>
              <p className="text-[13px] text-zinc-600">{fileSize(book.file_size_bytes)} · updated {new Date(book.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={action.busy} onClick={open} className={SMALL_DARK}>Download</button>
            {manages && <button type="button" disabled={action.busy} onClick={() => input.current?.click()} className={SMALL_LIGHT}>{action.busy ? 'Working…' : 'Replace'}</button>}
          </div>
        </div>
      ) : (
        !error && (
          <Empty icon={BookOpen} title="No handbook yet" text="A PDF about how this department works: rules, contacts, first steps for new people.">
            {manages && <button type="button" disabled={action.busy} onClick={() => input.current?.click()} className={SMALL_DARK}>{action.busy ? 'Uploading…' : 'Upload a PDF'}</button>}
          </Empty>
        )
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { EyeOff, FileCode2 } from 'lucide-react';
import { FILE_SECTIONS } from '../../tasksAdmin.constants';
import { filesBySection } from '../../tasksAdmin.model';
import type { TaskFileSection, TaskPackageFile } from '../../tasksAdmin.types';

const lineClass = (section: TaskFileSection, line: string) => {
  if (section !== 'solution') return '';
  if (line.startsWith('+') && !line.startsWith('+++')) return 'bg-emerald-50 text-emerald-800';
  if (line.startsWith('-') && !line.startsWith('---')) return 'bg-rose-50 text-rose-800';
  if (line.startsWith('@@')) return 'text-sky-700';
  return '';
};

/** Package files by section (code, visible tests, hidden tests, fix, transcript). */
export const TaskFileBrowser: React.FC<{ files: TaskPackageFile[] }> = ({ files }) => {
  const grouped = useMemo(() => filesBySection(files), [files]);
  const sections = FILE_SECTIONS.filter((s) => grouped[s.id].length > 0);
  const [section, setSection] = useState<TaskFileSection>(sections[0]?.id ?? 'repo');
  const [path, setPath] = useState<string | null>(null);

  useEffect(() => {
    setSection(sections[0]?.id ?? 'repo');
    setPath(null);
  }, [files]);

  const list = grouped[section] ?? [];
  const file = list.find((f) => f.path === path) ?? list[0];

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <div className="flex gap-1 overflow-x-auto border-b border-zinc-100 bg-zinc-50/70 px-2 py-1.5">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              setSection(s.id);
              setPath(null);
            }}
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-semibold cursor-pointer ${
              section === s.id ? 'bg-black text-white' : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-black'
            }`}
          >
            {s.id === 'hidden' && <EyeOff className="h-3 w-3" />}
            {s.label}
            <span className={section === s.id ? 'text-zinc-300' : 'text-zinc-500'}>{grouped[s.id].length}</span>
          </button>
        ))}
      </div>
      <div className="grid min-h-[320px] grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)]">
        <ul className="max-h-48 overflow-y-auto border-b border-zinc-100 py-1 md:max-h-[560px] md:border-b-0 md:border-r">
          {list.map((f) => (
            <li key={f.path}>
              <button
                type="button"
                onClick={() => setPath(f.path)}
                title={f.path}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] cursor-pointer ${
                  file?.path === f.path ? 'bg-zinc-100 font-semibold text-black' : 'text-zinc-600 hover:bg-zinc-50'
                }`}
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                <span className="truncate font-mono">{f.path}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="min-w-0">
          {file && (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-3 py-1.5 text-[11px] text-zinc-500">
                <span className="truncate font-mono">{file.path}</span>
                <span className="shrink-0">
                  {file.bytes.toLocaleString()} bytes{file.truncated ? ' · truncated' : ''}
                </span>
              </div>
              <pre tabIndex={0} className="max-h-[560px] overflow-auto py-2 text-[12px] leading-[1.55]">
                {file.text.split('\n').map((line, i) => (
                  <div key={i} className={`flex px-3 ${lineClass(section, line)}`}>
                    <span className="w-9 shrink-0 select-none pr-3 text-right text-zinc-300">{i + 1}</span>
                    <code className="whitespace-pre font-mono">{line || ' '}</code>
                  </div>
                ))}
              </pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

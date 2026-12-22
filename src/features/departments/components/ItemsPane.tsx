import React, { useState } from 'react';
import { FolderKanban, OctagonAlert, Plus } from 'lucide-react';
import { Banner, Empty, FIELD, SMALL_DARK, SMALL_LIGHT, TEXT_BUTTON } from '../../../components/formControls';
import type { DepartmentId } from '../../../types/database';
import { useAction } from '../../people';
import { ITEM_STATES } from '../departments.constants';
import { useDepartmentItems } from '../departments.controller';
import { sortItems } from '../departments.model';
import { addItem, removeItem, updateItem } from '../departments.service';
import type { DepartmentItem, ItemKind } from '../departments.types';

interface Values {
  title: string;
  summary: string;
  owner_name: string | null;
}

const ItemForm: React.FC<{ kind: ItemKind; item?: DepartmentItem; busy: boolean; onSave: (values: Values) => void; onCancel: () => void }> = ({ kind, item, busy, onSave, onCancel }) => {
  const [title, setTitle] = useState(item?.title ?? '');
  const [summary, setSummary] = useState(item?.summary ?? '');
  const [owner, setOwner] = useState(item?.owner_name ?? '');
  return (
    <form
      className="space-y-3 rounded-2xl border border-zinc-300 bg-white p-4 sm:p-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ title: title.trim(), summary: summary.trim(), owner_name: owner.trim() || null });
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder={kind === 'projects' ? 'Name of the project' : 'What is stopping the work?'} aria-label="Title" className={`${FIELD} h-12`} />
      <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} placeholder={kind === 'projects' ? 'Goal and next step (optional)' : 'What you need to go on (optional)'} aria-label="Details" className={`${FIELD} resize-y py-3 leading-relaxed`} />
      {kind === 'projects' && <input value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={120} placeholder="Who is responsible (optional)" aria-label="Who is responsible" className={`${FIELD} h-12`} />}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !title.trim()} className={SMALL_DARK}>{busy ? 'Saving…' : item ? 'Save' : kind === 'projects' ? 'Add project' : 'Report blocker'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className={SMALL_LIGHT}>Cancel</button>
      </div>
    </form>
  );
};

/** Projects or blockers of a department. Anybody in it can report a blocker; the chief and the CEOs change the rest. */
export const ItemsPane: React.FC<{ department: DepartmentId; kind: ItemKind; manages: boolean; onChanged: () => void }> = ({ department, kind, manages, onChanged }) => {
  const { data, error, reload } = useDepartmentItems(department);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const action = useAction();
  const states = ITEM_STATES[kind];
  const items = sortItems((data ?? []).filter((i) => i.resource_type === kind));
  const canAdd = manages || kind === 'blockers';
  const run = async (work: () => Promise<unknown>) => {
    if (!(await action.run(work))) return;
    setEditing(null);
    setRemoving(null);
    await reload();
    onChanged();
  };
  const addButton = <button type="button" onClick={() => setEditing('new')} className={SMALL_DARK}><Plus className="h-4 w-4" aria-hidden="true" />{kind === 'projects' ? 'Add project' : 'Report blocker'}</button>;

  return (
    <div className="space-y-3">
      <Banner banner={action.error ?? error ? { kind: 'err', text: (action.error ?? error)! } : null} />
      {editing === 'new' && <ItemForm kind={kind} busy={action.busy} onCancel={() => setEditing(null)} onSave={(v) => void run(() => addItem(department, kind, states.open, v))} />}
      {data && items.length === 0 && editing !== 'new' && (
        <Empty
          icon={kind === 'projects' ? FolderKanban : OctagonAlert}
          title={kind === 'projects' ? 'No projects yet' : 'Nothing is blocked'}
          text={kind === 'projects' ? 'Projects of this department are listed here, with who is responsible.' : 'If something stops your work, report it here. Your chief or the CEO gets a notification.'}
        >
          {canAdd && addButton}
        </Empty>
      )}
      {items.length > 0 && canAdd && editing !== 'new' && addButton}
      {!data && !error && <p className="text-[13px] text-zinc-600">Loading…</p>}
      <ul className="space-y-3">
        {items.map((item) =>
          editing === item.id ? (
            <li key={item.id}><ItemForm kind={kind} item={item} busy={action.busy} onCancel={() => setEditing(null)} onSave={(v) => void run(() => updateItem(item.id, kind === 'projects' ? v : { title: v.title, summary: v.summary }))} /></li>
          ) : (
            <li key={item.id} className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="min-w-0 break-words text-sm font-semibold text-black">{item.title}</h3>
                <span className={`shrink-0 rounded-md px-2 py-1 text-[12px] font-medium leading-none ${item.status === states.done ? 'bg-emerald-50 text-emerald-800' : kind === 'blockers' ? 'bg-red-50 text-red-700' : 'bg-zinc-100 text-zinc-700'}`}>
                  {item.status === states.done ? states.doneLabel : states.openLabel}
                </span>
              </div>
              {item.summary && <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-800">{item.summary}</p>}
              <p className="mt-2 text-[13px] text-zinc-600">{item.owner_name ? `${item.owner_name} · ` : ''}{new Date(item.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</p>
              {manages && (
                <div className="mt-2 flex flex-wrap gap-x-4">
                  {removing === item.id ? (
                    <>
                      <button type="button" disabled={action.busy} onClick={() => void run(() => removeItem(item.id))} className={`${TEXT_BUTTON} !text-red-700`}>Delete for good</button>
                      <button type="button" onClick={() => setRemoving(null)} className={TEXT_BUTTON}>Keep</button>
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={action.busy} onClick={() => void run(() => updateItem(item.id, { status: item.status === states.done ? states.open : states.done }))} className={TEXT_BUTTON}>{item.status === states.done ? states.reopen : states.finish}</button>
                      <button type="button" onClick={() => setEditing(item.id)} className={TEXT_BUTTON}>Edit</button>
                      <button type="button" onClick={() => setRemoving(item.id)} className={TEXT_BUTTON}>Delete</button>
                    </>
                  )}
                </div>
              )}
            </li>
          )
        )}
      </ul>
    </div>
  );
};

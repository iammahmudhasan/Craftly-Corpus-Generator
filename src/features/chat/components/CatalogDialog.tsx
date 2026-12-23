import React, { useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { FIELD, PRIMARY, TEXT_BUTTON } from '../../../components/formControls';
import { fetchCatalog, saveCatalogItem } from '../chat.service';
import type { Catalog, CatalogItem } from '../chat.types';
import type { CatalogNote } from '../crypto/extra';
import { ChatDialog } from './chatUi';

type Draft = Omit<CatalogItem, 'id'> & { id?: string };
const LABEL = 'block space-y-2 text-[13px] font-medium text-black';
const wordsOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** What Craftly offers. Everybody sends from it; heads, chiefs, the CEOs and the board keep it. */
export const CatalogDialog: React.FC<{ onClose: () => void; onSend: (item: CatalogNote) => void }> = ({ onClose, onSend }) => {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetchCatalog().then((c) => live && setCatalog(c), (err: unknown) => live && setError(wordsOf(err)));
    return () => {
      live = false;
    };
  }, []);
  const save = async (remove = false) => {
    if (!draft || busy) return;
    setBusy(true);
    setError(null);
    try {
      setCatalog(await saveCatalogItem(draft, remove));
      setDraft(null);
    } catch (err) {
      setError(wordsOf(err));
    }
    setBusy(false);
  };
  const alert = error && <p role="alert" className="mx-5 mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>;
  const set = (change: Partial<Draft>) => setDraft((d) => d && { ...d, ...change });
  if (draft) {
    return (
      <ChatDialog title={draft.id ? 'Change the item' : 'New item'} onClose={() => setDraft(null)}>
        <form className="flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {alert}
          <div className="min-h-0 space-y-4 overflow-y-auto px-5 pb-4 pt-1">
            <label className={LABEL}><span>Name</span><input autoFocus required value={draft.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} className={`${FIELD} h-12`} /></label>
            <label className={LABEL}><span>What it is</span><textarea value={draft.about} maxLength={500} rows={3} onChange={(e) => set({ about: e.target.value })} className={`${FIELD} resize-none py-3`} /></label>
            <label className={LABEL}><span>Price (optional)</span><input value={draft.price} maxLength={60} onChange={(e) => set({ price: e.target.value })} className={`${FIELD} h-12`} /></label>
            <label className={LABEL}><span>Link (optional)</span><input type="url" value={draft.link} maxLength={500} onChange={(e) => set({ link: e.target.value })} placeholder="https://" className={`${FIELD} h-12`} /></label>
          </div>
          <div className="shrink-0 space-y-2 border-t border-zinc-100 p-4 text-center">
            <button type="submit" disabled={busy || !draft.name.trim()} className={PRIMARY}>{busy ? 'Saving…' : 'Save'}</button>
            {draft.id && <button type="button" disabled={busy} onClick={() => void save(true)} className={TEXT_BUTTON}>Take it out of the catalog</button>}
          </div>
        </form>
      </ChatDialog>
    );
  }
  return (
    <ChatDialog title="Catalog" onClose={onClose}>
      {alert}
      <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
        {!catalog && !error && <li className="px-5 py-4 text-[13px] text-zinc-600">Loading…</li>}
        {catalog?.items.length === 0 && <li className="px-5 py-6 text-center text-[13px] leading-relaxed text-zinc-600">{catalog.can_edit ? 'Nothing here yet. Add what Craftly offers, and everybody can send it in a chat.' : 'Nothing here yet. Department heads and chiefs fill the catalog.'}</li>}
        {catalog?.items.map((item) => (
          <li key={item.id} className="flex items-center pr-3 hover:bg-zinc-50">
            <button type="button" aria-label={`Send ${item.name}`} onClick={() => onSend({ name: item.name, about: item.about, price: item.price, link: item.link })} className="min-w-0 flex-1 cursor-pointer py-3 pl-5 pr-2 text-left">
              <span className="flex justify-between gap-3 text-[15px] font-semibold text-black"><span className="truncate">{item.name}</span>{item.price && <span className="shrink-0 font-medium">{item.price}</span>}</span>
              {item.about && <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-zinc-600">{item.about}</span>}
            </button>
            {catalog.can_edit && <button type="button" onClick={() => setDraft(item)} aria-label={`Change ${item.name}`} className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-black"><Pencil className="h-[18px] w-[18px]" aria-hidden="true" /></button>}
          </li>
        ))}
      </ul>
      {catalog?.can_edit && <div className="shrink-0 border-t border-zinc-100 p-4"><button type="button" onClick={() => setDraft({ name: '', about: '', price: '', link: '' })} className={PRIMARY}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Add an item</button></div>}
    </ChatDialog>
  );
};

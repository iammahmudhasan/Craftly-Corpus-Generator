import { fetchPublicKeys } from './keys.service';
import { readIdentities, readPerson, writeIdentities, writePerson, type KeptIdentity, type KnownPerson } from './keyStore';
import { fingerprint, readPublicKeys, type PublicKeys } from './primitives';
import { announceKeys, currentMe, onSessionReset } from './session';

export interface Identity {
  id: string;
  userId: string;
  text: string;
  keys: PublicKeys;
}

const identities = new Map<string, Identity>();
const known = new Map<string, KnownPerson>();
onSessionReset(() => {
  identities.clear();
  known.clear();
});

const remember = (rows: ReadonlyArray<KeptIdentity>) => rows.forEach((row) => identities.set(row.id, { id: row.id, userId: row.user_id, text: row.public_keys, keys: readPublicKeys(row.public_keys) }));

/** From this device, and the rest from the server. */
async function read(ids: string[]): Promise<void> {
  remember(await readIdentities(ids).catch(() => []));
  const missing = ids.filter((id) => !identities.has(id));
  for (let i = 0; i < missing.length; i += 200) {
    const rows = await fetchPublicKeys(missing.slice(i, i + 200));
    remember(rows);
    void writeIdentities(rows).catch(() => undefined);
  }
}

const asked = new Map<string, Promise<void>>();
let batch: { ids: string[]; run: Promise<void> } | null = null;
/** Many messages ask for their writers at the same moment: that is one question. */
function ask(id: string): Promise<void> {
  const before = asked.get(id);
  if (before) return before;
  if (!batch) {
    const ids: string[] = [];
    const run = new Promise((go) => setTimeout(go, 2)).then(() => {
      batch = null;
      return read(ids);
    });
    batch = { ids, run };
  }
  batch.ids.push(id);
  const answer = batch.run.finally(() => asked.delete(id));
  asked.set(id, answer);
  return answer;
}

export async function loadIdentities(ids: Iterable<string>): Promise<void> {
  await Promise.all([...new Set(ids)].filter((id) => !identities.has(id)).map(ask));
}

export async function identityOf(id: string): Promise<Identity | null> {
  if (!identities.has(id)) await loadIdentities([id]);
  return identities.get(id) ?? null;
}

/** Remembers a person's keys at the first meeting, and notices when they come back with others. */
export async function meet(id: string): Promise<{ identity: Identity; person: KnownPerson }> {
  const me = currentMe();
  const identity = await identityOf(id);
  if (!me || !identity) throw new Error('The keys of a person could not be read.');
  const print = await fingerprint(identity.text);
  const before = known.get(identity.userId) ?? (await readPerson(me.userId, identity.userId));
  if (before?.print === print) {
    known.set(identity.userId, before);
    return { identity, person: before };
  }
  if (before?.identity === id) throw new Error('The keys of a person do not match what this device knows.');
  const person: KnownPerson = { identity: id, print, changedAt: before ? Date.now() : null };
  await writePerson(me.userId, identity.userId, person);
  known.set(identity.userId, person);
  if (person.changedAt) announceKeys();
  return { identity, person };
}

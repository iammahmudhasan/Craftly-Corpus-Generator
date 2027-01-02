import { supabase } from '../../lib/supabase';
import type { DepartmentId } from '../../types/database';
import { HANDBOOK_BUCKET } from './departments.constants';
import { handbookPath } from './departments.model';
import { areaArg, type PositionChoice } from '../people';
import type { DepartmentItem, DepartmentOverview, Handbook, ItemKind, JoinWish, UnitKey, UnitPeoplePage } from './departments.types';

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const fetchOverview = () => call<DepartmentOverview>('department_overview', { p_tz: timeZone() });

export const fetchUnitPeople = (unit: UnitKey, search: string, offset: number) =>
  call<UnitPeoplePage>('department_people', { p_unit: unit, p_search: search, p_tz: timeZone(), p_offset: offset });

export const requestDepartment = (wish: JoinWish) =>
  call<null>('request_department', { p_department: wish.department, p_reason: wish.reason, p_as_intern: wish.asIntern, p_branch: wish.branch, p_team: wish.team });

export const cancelRequest = () => call<null>('cancel_department_request');

export const declineRequest = (id: string) => call<null>('decline_department_request', { p_id: id });

/** A chief or head answers a request with a position. The CEOs place people through the people database. */
export const placeApplicant = (requestId: string, choice: PositionChoice) =>
  call<null>('place_applicant', { p_request: requestId, p_position_key: choice.positionKey, p_branch: choice.branch, p_intern: choice.intern === true, ...areaArg(choice.workArea) });

export const changeStaffPosition = (userId: string, choice: PositionChoice) =>
  call<null>('change_staff_position', { p_user_id: userId, p_position_key: choice.positionKey, p_intern: choice.intern === true, ...areaArg(choice.workArea) });

const ITEM_FIELDS = 'id, resource_type, title, summary, status, owner_name, created_at, updated_at';

export async function fetchItems(department: DepartmentId): Promise<DepartmentItem[]> {
  const { data, error } = await supabase
    .from('department_resources')
    .select(ITEM_FIELDS)
    .eq('department_id', department)
    .in('resource_type', ['projects', 'blockers'])
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentItem[];
}

export async function addItem(department: DepartmentId, kind: ItemKind, status: string, values: { title: string; summary: string; owner_name: string | null }): Promise<void> {
  const { error } = await supabase.from('department_resources').insert({ department_id: department, resource_type: kind, status, ...values });
  if (error) throw new Error(error.message);
}

/** The rules hide other people's rows instead of refusing, so nothing changed is an error here. */
const changed = ({ data, error }: { data: unknown[] | null; error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('This is not yours to change.');
};

export const updateItem = async (id: string, values: Partial<Pick<DepartmentItem, 'title' | 'summary' | 'status' | 'owner_name'>>) =>
  changed(await supabase.from('department_resources').update(values).eq('id', id).select('id'));

export const removeItem = async (id: string) => changed(await supabase.from('department_resources').delete().eq('id', id).select('id'));

export async function fetchHandbook(department: DepartmentId): Promise<Handbook | null> {
  const { data, error } = await supabase
    .from('department_playbooks')
    .select('department_id, filename, storage_path, file_size_bytes, updated_at')
    .eq('department_id', department)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Handbook | null;
}

export async function uploadHandbook(department: DepartmentId, title: string, userId: string, file: File): Promise<void> {
  const path = handbookPath(department);
  const stored = await supabase.storage.from(HANDBOOK_BUCKET).upload(path, file, { contentType: 'application/pdf', upsert: true });
  if (stored.error) throw new Error(stored.error.message);
  const { error } = await supabase.from('department_playbooks').upsert(
    { department_id: department, title, filename: file.name, storage_path: path, file_size_bytes: file.size, updated_by: userId, updated_at: new Date().toISOString() },
    { onConflict: 'department_id' }
  );
  if (error) throw new Error(error.message);
}

export async function handbookLink(book: Handbook): Promise<string> {
  const { data, error } = await supabase.storage.from(HANDBOOK_BUCKET).createSignedUrl(book.storage_path, 120, { download: book.filename });
  if (error || !data?.signedUrl) throw new Error('The handbook could not be opened. Try again in a moment.');
  return data.signedUrl;
}

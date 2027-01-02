import { supabase } from '../../lib/supabase';
import { PEOPLE_PAGE_SIZE } from './people.constants';
import type { MemberEvent, MemberRow, OrgChart, PeopleFilter, PeoplePage, PositionChoice, SignaturesPage, SigningFilter } from './people.types';

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const fetchOrgChart = () => call<OrgChart>('org_chart');

export const fetchMyPosition = () => call<{ key: string; title: string } | null>('my_position');

export const fetchPeople = (search: string, filter: PeopleFilter, offset: number) =>
  call<PeoplePage>('org_people', { p_search: search, p_filter: filter, p_limit: PEOPLE_PAGE_SIZE, p_offset: offset });

/** One row of the people database. */
export const fetchOrgPerson = (userId: string) => call<MemberRow | null>('org_person', { p_user_id: userId });

export const fetchSignatures = (search: string, filter: SigningFilter, offset: number) =>
  call<SignaturesPage>('conduct_people', { p_search: search, p_filter: filter, p_limit: PEOPLE_PAGE_SIZE, p_offset: offset });

export const fetchMemberHistory = (userId: string) => call<MemberEvent[]>('org_member_history', { p_user_id: userId });

/** Left out when there is none to name, as before areas existed. */
export const areaArg = (key: string | null): { p_area_key?: string } => (key ? { p_area_key: key } : {});

export const setMemberPosition = (userId: string, choice: PositionChoice) =>
  call<{ title: string }>('set_member_position', {
    p_user_id: userId,
    p_position_key: choice.positionKey,
    p_branch: choice.branch,
    p_interim: choice.interim,
    p_intern: choice.intern === true,
    ...areaArg(choice.workArea),
  });

/** An internship next to a permanent position; null ends it. */
export const setMemberInternship = (userId: string, positionKey: string | null, workArea: string | null = null) =>
  call<null>('set_member_internship', { p_user_id: userId, p_position_key: positionKey, ...areaArg(workArea) });

export const dismissMember = (userId: string, reason: string, mayReapply: boolean) =>
  call<null>('dismiss_member', { p_user_id: userId, p_reason: reason, p_may_reapply: mayReapply });

/** For somebody already removed: may the same email apply again. */
export const setMemberReapply = (userId: string, allowed: boolean) => call<null>('set_member_reapply', { p_user_id: userId, p_allowed: allowed });

export const reinstateMember = (userId: string) => call<null>('reinstate_member', { p_user_id: userId });

export const addOrgPosition = (department: string, title: string, team: string | null) =>
  call<string>('add_org_position', { p_department: department, p_title: title, p_team: team });

export const addWorkArea = (positionKey: string, title: string) => call<string>('add_org_area', { p_position_key: positionKey, p_title: title });

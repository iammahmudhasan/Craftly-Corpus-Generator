import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  buildDepartmentPlaybookStoragePath,
  type DepartmentId,
  type DepartmentResourceItem,
  type DepartmentResourceType,
  type LiveDepartmentMemberRow,
  type LiveDepartmentPlaybookRow,
} from '../../lib/workspaceDepartments';

export async function fetchDepartmentMembersRpc(
  departmentId: DepartmentId
): Promise<LiveDepartmentMemberRow[]> {
  try {
    const rpcRes = await supabase.rpc('get_department_members', {
      target_department: departmentId,
    });
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      return rpcRes.data as LiveDepartmentMemberRow[];
    }
    return [];
  } catch {
    return [];
  }
}

export async function fetchDepartmentResourcesList(
  departmentId: DepartmentId
): Promise<DepartmentResourceItem[]> {
  try {
    const resQuery = await supabase
      .from('department_resources')
      .select('id, resource_type, title, summary, status, owner_name, updated_at')
      .eq('department_id', departmentId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (resQuery.error || !Array.isArray(resQuery.data)) {
      return [];
    }

    return (
      resQuery.data as Array<{
        id: string;
        resource_type: Exclude<DepartmentResourceType, 'analytics' | 'members'>;
        title: string;
        summary: string;
        status: string;
        owner_name?: string | null;
        updated_at?: string | null;
      }>
    ).map((r) => ({
      id: r.id,
      resourceType: r.resource_type,
      title: r.title,
      summary: r.summary,
      status: r.status,
      ownerName: r.owner_name || 'Department Lead',
      updatedLabel: r.updated_at ? new Date(r.updated_at).toLocaleDateString() : 'Active',
    }));
  } catch {
    return [];
  }
}

export async function fetchDepartmentPlaybookRow(
  departmentId: DepartmentId
): Promise<LiveDepartmentPlaybookRow | null> {
  try {
    const playbookRes = await supabase
      .from('department_playbooks')
      .select('department_id, title, subtitle, filename, storage_path, file_size_bytes, updated_at')
      .eq('department_id', departmentId)
      .maybeSingle();

    if (!playbookRes.error && playbookRes.data) {
      return playbookRes.data as LiveDepartmentPlaybookRow;
    }
    return null;
  } catch {
    return null;
  }
}

export async function downloadDepartmentPlaybookBlob(storagePath: string): Promise<Blob | null> {
  if (!storagePath || !isSupabaseConfigured) return null;
  const { data: downloadedBlob, error: dlErr } = await supabase.storage
    .from('department-playbooks')
    .download(storagePath);
  if (dlErr || !downloadedBlob) return null;
  return downloadedBlob;
}

export async function uploadDepartmentPlaybookPdfRecord(params: {
  departmentId: DepartmentId;
  deptLabel: string;
  userId: string;
  file: File;
}): Promise<LiveDepartmentPlaybookRow> {
  const { departmentId, deptLabel, userId, file } = params;
  const storagePath = buildDepartmentPlaybookStoragePath(departmentId, file.name);

  const { error: uploadErr } = await supabase.storage
    .from('department-playbooks')
    .upload(storagePath, file, {
      contentType: 'application/pdf',
      upsert: true,
    });

  if (uploadErr) {
    throw new Error(uploadErr.message);
  }

  const nextRow: LiveDepartmentPlaybookRow = {
    department_id: departmentId,
    title: `${deptLabel} Executive Handbook`,
    subtitle: `Workspace product manual for ${deptLabel} executives.`,
    filename: file.name,
    storage_path: storagePath,
    file_size_bytes: file.size,
    updated_at: new Date().toISOString(),
  };

  const { error: upsertErr } = await supabase
    .from('department_playbooks')
    .upsert(
      {
        ...nextRow,
        updated_by: userId,
      },
      { onConflict: 'department_id' }
    );

  if (upsertErr) {
    throw new Error(upsertErr.message);
  }

  return nextRow;
}

export function triggerDepartmentBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

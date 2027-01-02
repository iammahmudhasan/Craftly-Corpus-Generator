export type UserRole = 'contributor' | 'admin';

export type DepartmentId =
  | 'operations'
  | 'marketing'
  | 'human_resources'
  | 'finance'
  | 'public_relations'
  | 'engineering_research';

export type UploadStatus = 'queued' | 'processing' | 'completed' | 'failed';
export type TrainingStatus = 'none' | 'in_training' | 'completed';
export type QualityStatus = 'unchecked' | 'in_quality_check' | 'needs_fix' | 'quality_passed';

export interface UserProfile {
  id: string;
  email: string | null;
  full_name: string | null;
  role: UserRole;
  department?: DepartmentId;
  position_title?: string | null;
  is_ceo?: boolean;
  reports_to?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CorpusUpload {
  id: string;
  corpus_seq?: number | null;
  contributor_seq?: number | null;
  batch_id: string;
  uploaded_by: string;
  original_filename: string;
  storage_path: string;
  file_size_bytes: number;
  sha256?: string | null;
  mime_type: string;
  dataset_name: string;
  model_version: string;
  status: UploadStatus;
  error_message?: string | null;
  is_trashed?: boolean;
  trashed_at?: string | null;
  trashed_by?: string | null;
  training_status?: TrainingStatus;
  training_queued_at?: string | null;
  training_queued_by?: string | null;
  in_quality_queue?: boolean;
  quality_status?: QualityStatus;
  quality_notes?: string | null;
  quality_queued_at?: string | null;
  quality_queued_by?: string | null;
  quality_checked_at?: string | null;
  quality_checked_by?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at?: string;
  uploader_profile?: UserProfile | null;
}

export interface CliApiKey {
  id: string;
  name: string;
  key_prefix: string;
  key_hash?: string;
  created_by: string;
  is_active: boolean;
  last_used_at?: string | null;
  expires_at?: string | null;
  created_at: string;
  owner_name?: string | null;
  owner_email?: string | null;
  is_owner?: boolean;
  can_copy?: boolean;
  /** 'admin' (full access) or 'upload' (uploads only). Missing means admin. */
  scope?: 'admin' | 'upload';
}

export interface AuditReferenceArchive {
  id: string;
  uploaded_by: string;
  original_filename: string;
  storage_path: string;
  file_size_bytes: number;
  sha256: string;
  mime_type: string;
  notes?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
  download_url?: string | null;
  expires_in_seconds?: number | null;
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: UserProfile;
        Insert: {
          id: string;
          email?: string | null;
          full_name?: string | null;
          role?: UserRole;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string | null;
          full_name?: string | null;
          role?: UserRole;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      corpus_uploads: {
        Row: CorpusUpload;
        Insert: {
          id?: string;
          batch_id: string;
          uploaded_by: string;
          original_filename: string;
          storage_path: string;
          file_size_bytes: number;
          sha256?: string | null;
          mime_type?: string;
          dataset_name?: string;
          model_version?: string;
          status?: UploadStatus;
          error_message?: string | null;
          is_trashed?: boolean;
          trashed_at?: string | null;
          trashed_by?: string | null;
          training_status?: TrainingStatus;
          training_queued_at?: string | null;
          training_queued_by?: string | null;
          in_quality_queue?: boolean;
          quality_status?: QualityStatus;
          quality_notes?: string | null;
          quality_queued_at?: string | null;
          quality_queued_by?: string | null;
          quality_checked_at?: string | null;
          quality_checked_by?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          batch_id?: string;
          uploaded_by?: string;
          original_filename?: string;
          storage_path?: string;
          file_size_bytes?: number;
          sha256?: string | null;
          mime_type?: string;
          dataset_name?: string;
          model_version?: string;
          status?: UploadStatus;
          error_message?: string | null;
          is_trashed?: boolean;
          trashed_at?: string | null;
          trashed_by?: string | null;
          training_status?: TrainingStatus;
          training_queued_at?: string | null;
          training_queued_by?: string | null;
          in_quality_queue?: boolean;
          quality_status?: QualityStatus;
          quality_notes?: string | null;
          quality_queued_at?: string | null;
          quality_queued_by?: string | null;
          quality_checked_at?: string | null;
          quality_checked_by?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}

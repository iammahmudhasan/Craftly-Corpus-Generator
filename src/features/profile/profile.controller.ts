import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { normalizeDisplayName, validateAvatarFile } from './profile.model';

/** Manages ProfileModal form state, avatar staging/crop toggle, keyboard escape, and save lifecycle. */
export function useProfileModalController(params: {
  isOpen: boolean;
  onClose: () => void;
  onProfileSaved?: () => void;
}) {
  const { isOpen, onClose, onProfileSaved } = params;
  const { user, profile, updateProfile } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    '';

  const [fullName, setFullName] = useState(initialName);
  const [rawSourceFile, setRawSourceFile] = useState<File | null>(null);
  const [rawSourceUrl, setRawSourceUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(profile?.avatar_url ?? null);
  const [isEditingPhoto, setIsEditingPhoto] = useState(false);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Reset the form only when the modal opens. Profile updates that land while it is open
  // (including this user's own save) must not wipe in-progress edits or the success note.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!justOpened) return;
    setFullName(
      profile?.full_name ||
        user?.user_metadata?.full_name ||
        user?.email?.split('@')[0] ||
        ''
    );
    setRawSourceFile(null);
    setSelectedFile(null);
    setPreviewUrl(profile?.avatar_url ?? null);
    setIsEditingPhoto(false);
    setRemoveAvatar(false);
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [isOpen, profile?.full_name, profile?.avatar_url, user?.email, user?.user_metadata?.full_name]);

  useEffect(() => {
    if (!rawSourceFile) {
      setRawSourceUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(rawSourceFile);
    setRawSourceUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [rawSourceFile]);

  useEffect(() => {
    if (!selectedFile) return;
    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedFile]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyPaddingRight = body.style.paddingRight;

    const scrollbarWidth = window.innerWidth - html.clientWidth;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      body.style.paddingRight = prevBodyPaddingRight;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        if (isEditingPhoto) {
          setIsEditingPhoto(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, saving, isEditingPhoto, onClose]);

  const isAdmin = String(profile?.role || '').trim().toLowerCase() === 'admin';
  const displayedAvatarUrl = removeAvatar ? null : previewUrl;
  const hasExistingOrStagedAvatar = Boolean(displayedAvatarUrl);
  const normalizedInput = normalizeDisplayName(fullName);
  const hasNameChanged = normalizedInput.value !== (profile?.full_name || '').trim();
  const hasAvatarChanged = Boolean(selectedFile) || (removeAvatar && Boolean(profile?.avatar_url));
  const hasChanges = hasNameChanged || hasAvatarChanged;
  const editorImageSrc = rawSourceUrl ?? displayedAvatarUrl;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const check = validateAvatarFile(file);
    if (!check.ok) {
      setErrorMessage(check.error || 'Invalid image file.');
      return;
    }
    setErrorMessage(null);
    setSuccessMessage(null);
    setRemoveAvatar(false);
    setRawSourceFile(file);
    setIsEditingPhoto(true);
  };

  const handleClearPhoto = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (selectedFile || rawSourceFile) {
      setSelectedFile(null);
      setRawSourceFile(null);
      setPreviewUrl(profile?.avatar_url ?? null);
      if (profile?.avatar_url) {
        setRemoveAvatar(false);
      }
      return;
    }
    if (profile?.avatar_url) {
      setRemoveAvatar(true);
      setPreviewUrl(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const nameCheck = normalizeDisplayName(fullName);
    if (nameCheck.error) {
      setErrorMessage(nameCheck.error);
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const { error } = await updateProfile({
        fullName: nameCheck.value,
        avatarFile: selectedFile,
        removeAvatar,
      });
      if (error) {
        setErrorMessage(error.message || 'Could not update profile.');
        return;
      }

      setSelectedFile(null);
      setRemoveAvatar(false);
      setSuccessMessage('Profile updated successfully.');
      onProfileSaved?.();
      setTimeout(() => {
        onClose();
      }, 650);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return {
    user,
    profile,
    fileInputRef,
    fullName,
    setFullName,
    rawSourceFile,
    setRawSourceFile,
    selectedFile,
    setSelectedFile,
    isEditingPhoto,
    setIsEditingPhoto,
    setRemoveAvatar,
    saving,
    errorMessage,
    setErrorMessage,
    successMessage,
    setSuccessMessage,
    isAdmin,
    displayedAvatarUrl,
    hasExistingOrStagedAvatar,
    normalizedInput,
    hasChanges,
    editorImageSrc,
    handleFileChange,
    handleClearPhoto,
    handleSubmit,
  };
}

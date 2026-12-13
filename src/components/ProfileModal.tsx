import React from 'react';
import {
  ALLOWED_AVATAR_MIME_TYPES,
  MAX_DISPLAY_NAME_LENGTH,
  useProfileModalController,
} from '../features/profile';
import { UserAvatar } from './UserAvatar';
import { AvatarCropEditor } from './AvatarCropEditor';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Crop,
  Loader2,
  Shield,
  Trash2,
  User,
  X,
} from 'lucide-react';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProfileSaved?: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  onProfileSaved,
}) => {
  const {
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
  } = useProfileModalController({ isOpen, onClose, onProfileSaved });

  if (!isOpen || !user) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4 overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-settings-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto overscroll-contain rounded-xl bg-white border border-zinc-300 shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between bg-[#FAFAFA] sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            <h2 id="profile-settings-title" className="text-base font-bold text-black">
              {isEditingPhoto ? 'Edit Profile Picture' : 'Profile Settings'}
            </h2>
            {!isEditingPhoto &&
              (isAdmin ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-black text-white">
                  <Shield className="w-2.5 h-2.5" />
                  <span>Admin</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-white text-zinc-900 border border-zinc-300">
                  <User className="w-2.5 h-2.5 text-zinc-600" />
                  <span>Contributor</span>
                </span>
              ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-zinc-500 hover:text-black p-1 rounded-md hover:bg-zinc-200/60 transition-colors disabled:opacity-50"
            aria-label="Close profile settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Interactive Photo Crop/Edit Mode vs Profile Form */}
        {isEditingPhoto && editorImageSrc ? (
          <div className="p-6">
            <AvatarCropEditor
              imageSrc={editorImageSrc}
              originalFile={rawSourceFile}
              disabled={saving}
              onCancel={() => {
                setIsEditingPhoto(false);
                if (!selectedFile) {
                  setRawSourceFile(null);
                }
              }}
              onApply={(editedFile) => {
                setSelectedFile(editedFile);
                setRemoveAvatar(false);
                setIsEditingPhoto(false);
              }}
            />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {errorMessage && (
              <div className="p-3 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-black mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {successMessage && (
              <div className="p-3 rounded-lg bg-zinc-50 border border-zinc-300 text-black text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-black" />
                <span>{successMessage}</span>
              </div>
            )}

            {/* Avatar Picker */}
            <div className="flex items-center gap-4">
              <div className="relative group shrink-0">
                <UserAvatar
                  name={fullName || user.email}
                  avatarUrl={displayedAvatarUrl}
                  size="xl"
                  priority
                  className="border-zinc-300"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving}
                  className="absolute bottom-0 right-0 z-10 w-7 h-7 rounded-full bg-black text-white border-2 border-white flex items-center justify-center hover:bg-zinc-800 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                  title="Choose profile picture"
                  aria-label="Choose profile picture"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="text-xs font-semibold text-black">Profile Picture</div>
                <p className="text-[11px] text-zinc-500 leading-snug">
                  JPG, PNG, WebP, or GIF. Automatically cropped square and compressed cleanly.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_AVATAR_MIME_TYPES.join(',')}
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-xs font-medium text-black transition-colors disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{hasExistingOrStagedAvatar ? 'Change Photo' : 'Upload Photo'}</span>
                  </button>
                  {hasExistingOrStagedAvatar && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMessage(null);
                          setSuccessMessage(null);
                          setIsEditingPhoto(true);
                        }}
                        disabled={saving}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-zinc-300 hover:border-black bg-zinc-50 hover:bg-zinc-100 text-xs font-medium text-black transition-colors disabled:opacity-50"
                        title="Crop, zoom, rotate, or apply filters to this photo"
                      >
                        <Crop className="w-3 h-3" />
                        <span>Edit / Crop</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClearPhoto}
                        disabled={saving}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-zinc-200 hover:border-red-400 bg-white text-xs font-medium text-zinc-600 hover:text-red-700 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{selectedFile ? 'Revert' : 'Remove'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Display Name */}
            <div className="space-y-1.5">
              <label
                htmlFor="profile-display-name"
                className="block text-xs font-semibold text-black"
              >
                Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  setErrorMessage(null);
                }}
                maxLength={MAX_DISPLAY_NAME_LENGTH}
                disabled={saving}
                placeholder="Enter your display name"
                className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 py-2 text-xs text-black placeholder-zinc-400 transition-colors disabled:opacity-60"
              />
              <p className="text-[11px] text-zinc-500">
                Visible in your top bar, welcome header, and corpus upload records.
              </p>
            </div>

            {/* Account Email (Read-only) */}
            <div className="space-y-1">
              <span className="block text-xs font-semibold text-zinc-700">Email Address</span>
              <div className="px-3 py-2 rounded-lg bg-zinc-50 border border-zinc-200 text-xs font-mono text-zinc-600 truncate">
                {user.email || profile?.email || '—'}
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="pt-3 border-t border-zinc-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-3.5 py-2 rounded-lg border border-zinc-300 hover:border-black bg-white text-xs font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !hasChanges || Boolean(normalizedInput.error)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold transition-colors disabled:opacity-45"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Save Changes</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

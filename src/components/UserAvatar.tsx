import React, { useEffect, useState } from 'react';

interface UserAvatarProps {
  name: string | null | undefined;
  avatarUrl?: string | null;
  size?: '2xs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  '2xs': 'w-5 h-5 text-[9px]',
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-20 h-20 text-2xl',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  avatarUrl,
  size = 'sm',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const trimmedName = (name || '').trim();
  const initial = (trimmedName.charAt(0) || 'M').toUpperCase();
  const sizeClass = SIZE_CLASSES[size];
  const hasValidImg = Boolean(avatarUrl && avatarUrl.trim() && !imgFailed);

  return (
    <div
      className={`${sizeClass} rounded-full bg-zinc-100 border border-zinc-300 flex items-center justify-center font-bold text-black shrink-0 overflow-hidden select-none ${className}`}
    >
      {hasValidImg ? (
        <img
          src={avatarUrl!}
          alt={trimmedName ? `${trimmedName} avatar` : 'User avatar'}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
};

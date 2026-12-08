import React, { useEffect, useRef, useState } from 'react';
import {
  buildAvatarRetryUrl,
  evictAvatarCacheEntry,
  getInstantAvatarSrc,
  warmAvatarCache,
} from '../lib/avatarCache';

interface UserAvatarProps {
  name: string | null | undefined;
  avatarUrl?: string | null;
  size?: '2xs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  priority?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  '2xs': 'w-5 h-5 text-[9px]',
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-20 h-20 text-2xl',
};

const RETRY_DELAYS_MS = [500, 1500, 3500] as const;

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  avatarUrl,
  size = 'sm',
  className = '',
  priority = false,
}) => {
  const normalizedUrl = avatarUrl && avatarUrl.trim() ? avatarUrl.trim() : null;
  const [cachedSrc, setCachedSrc] = useState<string | null>(() =>
    getInstantAvatarSrc(normalizedUrl)
  );
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    setRetryAttempt(0);
    setImgFailed(false);

    if (!normalizedUrl) {
      setCachedSrc(null);
      return;
    }

    const instant = getInstantAvatarSrc(normalizedUrl);
    setCachedSrc(instant);

    if (instant || normalizedUrl.startsWith('data:') || normalizedUrl.startsWith('blob:')) {
      return;
    }

    let cancelled = false;
    void warmAvatarCache(normalizedUrl).then((resolved) => {
      if (!cancelled && resolved) {
        setCachedSrc(resolved);
        setImgFailed(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [normalizedUrl]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  // Automatically recover failed remote avatars if browser regains network connectivity
  useEffect(() => {
    if (!imgFailed || !normalizedUrl || typeof window === 'undefined') return;
    const handleOnline = () => {
      setImgFailed(false);
      setRetryAttempt((prev) => prev + 1);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [imgFailed, normalizedUrl]);

  const handleImageError = () => {
    if (!normalizedUrl) {
      setImgFailed(true);
      return;
    }

    // If a cached local data/blob URI somehow failed, evict it and fall back cleanly to CDN URL
    if (cachedSrc) {
      evictAvatarCacheEntry(normalizedUrl);
      setCachedSrc(null);
      setRetryAttempt(1);
      return;
    }

    if (retryAttempt < RETRY_DELAYS_MS.length) {
      const delay = RETRY_DELAYS_MS[retryAttempt];
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
      retryTimerRef.current = setTimeout(() => {
        setRetryAttempt((prev) => prev + 1);
        setImgFailed(false);
      }, delay);
      return;
    }

    setImgFailed(true);
  };

  const trimmedName = (name || '').trim();
  const initial = (trimmedName.charAt(0) || 'M').toUpperCase();
  const sizeClass = SIZE_CLASSES[size];

  const activeSrc = normalizedUrl
    ? cachedSrc || buildAvatarRetryUrl(normalizedUrl, retryAttempt)
    : null;
  const hasValidImg = Boolean(activeSrc && !imgFailed);

  const imgProps: React.ImgHTMLAttributes<HTMLImageElement> & {
    fetchPriority?: 'high' | 'low' | 'auto';
  } = {
    src: activeSrc || undefined,
    alt: trimmedName ? `${trimmedName} avatar` : 'User avatar',
    onError: handleImageError,
    className: 'w-full h-full object-cover',
    loading: 'eager',
    decoding: 'async',
    fetchPriority: priority ? 'high' : 'auto',
  };

  return (
    <div
      className={`${sizeClass} rounded-full bg-zinc-100 border border-zinc-300 flex items-center justify-center font-bold text-black shrink-0 overflow-hidden select-none ${className}`}
    >
      {hasValidImg ? <img {...imgProps} /> : <span>{initial}</span>}
    </div>
  );
};

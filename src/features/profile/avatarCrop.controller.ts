import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AVATAR_PREVIEW_CROP_SIZE,
  AVATAR_PREVIEW_STAGE_SIZE,
  clampCropOffsets,
  MAX_AVATAR_OUTPUT_BYTES,
  MAX_AVATAR_ZOOM,
  MIN_AVATAR_ZOOM,
  normalizeRotationDeg,
  type AvatarCropTransform,
  type exportCroppedAvatarFile as ExportCroppedAvatarFn,
  type renderAvatarToCanvas as RenderAvatarFn,
} from '../../lib/profileHelpers';

export const DEFAULT_AVATAR_TRANSFORM: AvatarCropTransform = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
  rotationDeg: 0,
  flipH: false,
  filterId: 'original',
  brightnessPct: 100,
};

interface UseAvatarCropControllerParams {
  imageSrc: string;
  originalFile: File | null;
  disabled: boolean;
  onApply: (editedFile: File) => void;
  renderCanvas: typeof RenderAvatarFn;
  exportCropped: typeof ExportCroppedAvatarFn;
}

/** Controller hook managing image loading, drag/wheel crop transforms, canvas rendering, and export. */
export function useAvatarCropController({
  imageSrc,
  originalFile,
  disabled,
  onApply,
  renderCanvas,
  exportCropped,
}: UseAvatarCropControllerParams) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  } | null>(null);

  const [imgDims, setImgDims] = useState<{ width: number; height: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [transform, setTransform] = useState<AvatarCropTransform>(DEFAULT_AVATAR_TRANSFORM);
  const [isDragging, setIsDragging] = useState(false);
  const [exporting, setExporting] = useState(false);

  const isGifSource = originalFile?.type.toLowerCase() === 'image/gif';

  useEffect(() => {
    let cancelled = false;
    setImgDims(null);
    setLoadError(null);
    setTransform(DEFAULT_AVATAR_TRANSFORM);
    loadedImageRef.current = null;

    const img = new Image();
    if (!imageSrc.startsWith('blob:') && !imageSrc.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (cancelled) return;
      loadedImageRef.current = img;
      setImgDims({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError(
        'Could not load this image for editing. Try selecting an image file from your device.'
      );
    };
    img.src = imageSrc;

    return () => {
      cancelled = true;
    };
  }, [imageSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = loadedImageRef.current;
    if (!canvas || !img || !imgDims) return;

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    canvas.width = AVATAR_PREVIEW_STAGE_SIZE * dpr;
    canvas.height = AVATAR_PREVIEW_STAGE_SIZE * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderCanvas({
      ctx,
      source: img,
      naturalWidth: imgDims.width,
      naturalHeight: imgDims.height,
      canvasSize: AVATAR_PREVIEW_STAGE_SIZE,
      targetCropSize: AVATAR_PREVIEW_CROP_SIZE,
      previewCropSize: AVATAR_PREVIEW_CROP_SIZE,
      transform,
    });
  }, [imgDims, renderCanvas, transform]);

  const updateClampedTransform = useCallback(
    (updater: (prev: AvatarCropTransform) => AvatarCropTransform) => {
      setTransform((prev) => {
        const next = updater(prev);
        if (!imgDims) return next;
        const clampedZoom = Math.min(MAX_AVATAR_ZOOM, Math.max(MIN_AVATAR_ZOOM, next.zoom));
        const normRot = normalizeRotationDeg(next.rotationDeg);
        const clamped = clampCropOffsets({
          offsetX: next.offsetX,
          offsetY: next.offsetY,
          naturalWidth: imgDims.width,
          naturalHeight: imgDims.height,
          cropSize: AVATAR_PREVIEW_CROP_SIZE,
          zoom: clampedZoom,
          rotationDeg: normRot,
        });
        return {
          ...next,
          zoom: clampedZoom,
          rotationDeg: normRot,
          offsetX: clamped.offsetX,
          offsetY: clamped.offsetY,
        };
      });
    },
    [imgDims]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgDims || disabled || exporting) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: transform.offsetX,
      origOffsetY: transform.offsetY,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    updateClampedTransform((prev) => ({
      ...prev,
      offsetX: drag.origOffsetX + dx,
      offsetY: drag.origOffsetY + dy,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      dragStateRef.current = null;
      setIsDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!imgDims || disabled || exporting) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    updateClampedTransform((prev) => ({
      ...prev,
      zoom: prev.zoom + delta,
    }));
  };

  const handleApplyCrop = async () => {
    const img = loadedImageRef.current;
    if (!img || !imgDims || exporting) return;

    setExporting(true);
    setLoadError(null);
    try {
      const preferredMime = originalFile?.type === 'image/png' ? 'image/png' : 'image/webp';
      const croppedFile = await exportCropped({
        source: img,
        naturalWidth: imgDims.width,
        naturalHeight: imgDims.height,
        transform,
        preferredMime,
        previewCropSize: AVATAR_PREVIEW_CROP_SIZE,
      });
      onApply(croppedFile);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to render cropped photo.');
    } finally {
      setExporting(false);
    }
  };

  const handleKeepOriginalGif = () => {
    if (!originalFile) return;
    if (originalFile.size > MAX_AVATAR_OUTPUT_BYTES) {
      setLoadError('Animated GIF exceeds the 2 MB limit; apply a static crop or pick a smaller GIF.');
      return;
    }
    onApply(originalFile);
  };

  const isEdited =
    transform.offsetX !== 0 ||
    transform.offsetY !== 0 ||
    transform.zoom !== 1 ||
    transform.rotationDeg !== 0 ||
    transform.flipH ||
    transform.filterId !== 'original' ||
    (transform.brightnessPct ?? 100) !== 100;

  return {
    canvasRef,
    imgDims,
    loadError,
    transform,
    setTransform,
    isDragging,
    exporting,
    isGifSource,
    isEdited,
    updateClampedTransform,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleWheel,
    handleApplyCrop,
    handleKeepOriginalGif,
    resetTransform: () => setTransform(DEFAULT_AVATAR_TRANSFORM),
  };
}

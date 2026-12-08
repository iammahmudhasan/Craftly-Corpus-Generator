import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AVATAR_FILTER_PRESETS,
  AVATAR_PREVIEW_CROP_SIZE,
  AVATAR_PREVIEW_STAGE_SIZE,
  clampCropOffsets,
  exportCroppedAvatarFile,
  MAX_AVATAR_OUTPUT_BYTES,
  MAX_AVATAR_ZOOM,
  MIN_AVATAR_ZOOM,
  normalizeRotationDeg,
  renderAvatarToCanvas,
  type AvatarCropTransform,
  type AvatarFilterPreset,
} from '../lib/profileHelpers';
import {
  AlertCircle,
  Check,
  FlipHorizontal2,
  Loader2,
  Move,
  RotateCcw,
  RotateCw,
  Sun,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface AvatarCropEditorProps {
  imageSrc: string;
  originalFile?: File | null;
  disabled?: boolean;
  onCancel: () => void;
  onApply: (editedFile: File) => void;
}

const DEFAULT_TRANSFORM: AvatarCropTransform = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
  rotationDeg: 0,
  flipH: false,
  filterId: 'original',
  brightnessPct: 100,
};

export const AvatarCropEditor: React.FC<AvatarCropEditorProps> = ({
  imageSrc,
  originalFile = null,
  disabled = false,
  onCancel,
  onApply,
}) => {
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
  const [transform, setTransform] = useState<AvatarCropTransform>(DEFAULT_TRANSFORM);
  const [isDragging, setIsDragging] = useState(false);
  const [exporting, setExporting] = useState(false);

  const isGifSource = originalFile?.type.toLowerCase() === 'image/gif';

  // Load image cleanly with CORS support when editing an already-saved bucket image
  useEffect(() => {
    let cancelled = false;
    setImgDims(null);
    setLoadError(null);
    setTransform(DEFAULT_TRANSFORM);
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

  // Draw live preview onto retina-scaled canvas whenever transform or image updates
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
    renderAvatarToCanvas({
      ctx,
      source: img,
      naturalWidth: imgDims.width,
      naturalHeight: imgDims.height,
      canvasSize: AVATAR_PREVIEW_STAGE_SIZE,
      targetCropSize: AVATAR_PREVIEW_CROP_SIZE,
      previewCropSize: AVATAR_PREVIEW_CROP_SIZE,
      transform,
    });
  }, [imgDims, transform]);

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
      const preferredMime =
        originalFile?.type === 'image/png' ? 'image/png' : 'image/webp';
      const croppedFile = await exportCroppedAvatarFile({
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

  return (
    <div className="space-y-4">
      {loadError && (
        <div className="p-2.5 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-black mt-0.5" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Interactive Circular Crop Stage */}
      <div className="flex flex-col items-center">
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          style={{
            width: `${AVATAR_PREVIEW_STAGE_SIZE}px`,
            height: `${AVATAR_PREVIEW_STAGE_SIZE}px`,
          }}
          className="relative rounded-xl bg-zinc-900 overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing border border-zinc-300 shadow-inner flex items-center justify-center"
        >
          {!imgDims && !loadError && (
            <div className="flex flex-col items-center gap-1.5 text-zinc-300 text-xs font-mono">
              <Loader2 className="w-5 h-5 animate-spin text-white" />
              <span>Loading image...</span>
            </div>
          )}

          <canvas
            ref={canvasRef}
            style={{
              width: `${AVATAR_PREVIEW_STAGE_SIZE}px`,
              height: `${AVATAR_PREVIEW_STAGE_SIZE}px`,
            }}
            className="block"
          />

          {/* Circular Crop Cutout & Subtle Drag Grid Overlay */}
          <div
            aria-hidden="true"
            style={{
              width: `${AVATAR_PREVIEW_CROP_SIZE}px`,
              height: `${AVATAR_PREVIEW_CROP_SIZE}px`,
              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.52)',
            }}
            className="pointer-events-none absolute rounded-full border-2 border-white/95 overflow-hidden"
          >
            {isDragging && (
              <div className="w-full h-full grid grid-cols-3 grid-rows-3">
                <div className="border-r border-b border-white/30" />
                <div className="border-r border-b border-white/30" />
                <div className="border-b border-white/30" />
                <div className="border-r border-b border-white/30" />
                <div className="border-r border-b border-white/30" />
                <div className="border-b border-white/30" />
                <div className="border-r border-white/30" />
                <div className="border-r border-white/30" />
                <div />
              </div>
            )}
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[11px] font-mono text-zinc-500">
          <Move className="w-3 h-3" />
          <span>Drag to reposition • Scroll or slide to zoom</span>
        </div>
      </div>

      {/* Sliders: Zoom & Brightness */}
      <div className="space-y-2.5 bg-[#FAFAFA] border border-zinc-200 rounded-xl p-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => updateClampedTransform((p) => ({ ...p, zoom: p.zoom - 0.15 }))}
            disabled={!imgDims || transform.zoom <= MIN_AVATAR_ZOOM || disabled}
            className="p-1 rounded border border-zinc-200 hover:border-black bg-white text-zinc-700 hover:text-black disabled:opacity-40"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={MIN_AVATAR_ZOOM}
            max={MAX_AVATAR_ZOOM}
            step={0.02}
            value={transform.zoom}
            onChange={(e) =>
              updateClampedTransform((p) => ({ ...p, zoom: Number(e.target.value) }))
            }
            disabled={!imgDims || disabled}
            aria-label="Zoom level"
            className="flex-1 h-1.5 bg-zinc-300 rounded-lg appearance-none cursor-pointer accent-black"
          />
          <button
            type="button"
            onClick={() => updateClampedTransform((p) => ({ ...p, zoom: p.zoom + 0.15 }))}
            disabled={!imgDims || transform.zoom >= MAX_AVATAR_ZOOM || disabled}
            className="p-1 rounded border border-zinc-200 hover:border-black bg-white text-zinc-700 hover:text-black disabled:opacity-40"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="w-10 text-right text-[11px] font-mono font-semibold text-black tabular-nums">
            {transform.zoom.toFixed(1)}x
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className="inline-flex items-center justify-center w-6 h-6 text-zinc-600 shrink-0"
            title="Brightness"
          >
            <Sun className="w-3.5 h-3.5" />
          </span>
          <input
            type="range"
            min={75}
            max={125}
            step={1}
            value={transform.brightnessPct ?? 100}
            onChange={(e) =>
              setTransform((p) => ({ ...p, brightnessPct: Number(e.target.value) }))
            }
            disabled={!imgDims || disabled}
            aria-label="Brightness"
            className="flex-1 h-1.5 bg-zinc-300 rounded-lg appearance-none cursor-pointer accent-black"
          />
          <span className="w-10 text-right text-[11px] font-mono text-zinc-600 tabular-nums">
            {transform.brightnessPct ?? 100}%
          </span>
        </div>
      </div>

      {/* Rotate, Flip & Reset Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              updateClampedTransform((p) => ({ ...p, rotationDeg: p.rotationDeg - 90 }))
            }
            disabled={!imgDims || disabled}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black disabled:opacity-40"
            title="Rotate 90° left"
          >
            <RotateCcw className="w-3 h-3" />
            <span>-90°</span>
          </button>
          <button
            type="button"
            onClick={() =>
              updateClampedTransform((p) => ({ ...p, rotationDeg: p.rotationDeg + 90 }))
            }
            disabled={!imgDims || disabled}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black disabled:opacity-40"
            title="Rotate 90° right"
          >
            <RotateCw className="w-3 h-3" />
            <span>+90°</span>
          </button>
          <button
            type="button"
            onClick={() => setTransform((p) => ({ ...p, flipH: !p.flipH }))}
            disabled={!imgDims || disabled}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors disabled:opacity-40 ${
              transform.flipH
                ? 'border-black bg-black text-white'
                : 'border-zinc-300 hover:border-black bg-white text-zinc-800 hover:text-black'
            }`}
            title="Flip horizontally"
          >
            <FlipHorizontal2 className="w-3 h-3" />
            <span>Flip</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setTransform(DEFAULT_TRANSFORM)}
          disabled={!imgDims || !isEdited || disabled}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-zinc-200 hover:border-black bg-zinc-50 text-[11px] font-medium text-zinc-700 hover:text-black disabled:opacity-40"
        >
          <Undo2 className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Filter Presets */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
          Photo Style
        </div>
        <div className="flex flex-wrap gap-1.5">
          {AVATAR_FILTER_PRESETS.map((preset) => {
            const active = transform.filterId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  setTransform((p) => ({
                    ...p,
                    filterId: preset.id as AvatarFilterPreset,
                  }))
                }
                disabled={!imgDims || disabled}
                className={`h-7 px-2.5 rounded-md text-[11px] font-medium border transition-colors disabled:opacity-40 ${
                  active
                    ? 'bg-black text-white border-black font-semibold'
                    : 'bg-white text-zinc-700 border-zinc-300 hover:border-black hover:text-black'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Footer */}
      <div className="pt-3 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-2">
        {isGifSource && originalFile && originalFile.size <= MAX_AVATAR_OUTPUT_BYTES ? (
          <button
            type="button"
            onClick={handleKeepOriginalGif}
            disabled={exporting || disabled}
            className="text-[11px] font-medium text-zinc-600 hover:text-black underline underline-offset-2"
          >
            Use original animated GIF
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={onCancel}
            disabled={exporting || disabled}
            className="px-3.5 py-2 rounded-lg border border-zinc-300 hover:border-black bg-white text-xs font-medium text-zinc-800 hover:text-black transition-colors disabled:opacity-50"
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => void handleApplyCrop()}
            disabled={!imgDims || exporting || disabled}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold transition-colors disabled:opacity-45"
          >
            {exporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                <span>Applying...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5 text-white" />
                <span>Apply Photo</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

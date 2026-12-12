import React from 'react';
import { AlertCircle, Check, Loader2, Move } from 'lucide-react';
import {
  AVATAR_PREVIEW_CROP_SIZE,
  AVATAR_PREVIEW_STAGE_SIZE,
  exportCroppedAvatarFile,
  MAX_AVATAR_OUTPUT_BYTES,
  renderAvatarToCanvas,
} from '../lib/profileHelpers';
import { useAvatarCropController } from '../features/profile/avatarCrop.controller';
import { AvatarCropControls } from '../features/profile/components/AvatarCropControls';

interface AvatarCropEditorProps {
  imageSrc: string;
  originalFile?: File | null;
  disabled?: boolean;
  onCancel: () => void;
  onApply: (editedFile: File) => void;
}

export const AvatarCropEditor: React.FC<AvatarCropEditorProps> = ({
  imageSrc,
  originalFile = null,
  disabled = false,
  onCancel,
  onApply,
}) => {
  const {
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
    resetTransform,
  } = useAvatarCropController({
    imageSrc,
    originalFile,
    disabled,
    onApply,
    renderCanvas: renderAvatarToCanvas,
    exportCropped: exportCroppedAvatarFile,
  });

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

      <AvatarCropControls
        imgLoaded={Boolean(imgDims)}
        disabled={disabled}
        isEdited={isEdited}
        transform={transform}
        updateClampedTransform={updateClampedTransform}
        setTransform={setTransform}
        onReset={resetTransform}
      />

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

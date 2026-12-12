import React from 'react';
import {
  FlipHorizontal2,
  RotateCcw,
  RotateCw,
  Sun,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AVATAR_FILTER_PRESETS,
  MAX_AVATAR_ZOOM,
  MIN_AVATAR_ZOOM,
  type AvatarCropTransform,
  type AvatarFilterPreset,
} from '../../../lib/profileHelpers';

interface AvatarCropControlsProps {
  imgLoaded: boolean;
  disabled: boolean;
  isEdited: boolean;
  transform: AvatarCropTransform;
  updateClampedTransform: (updater: (prev: AvatarCropTransform) => AvatarCropTransform) => void;
  setTransform: React.Dispatch<React.SetStateAction<AvatarCropTransform>>;
  onReset: () => void;
}

/** Zoom, brightness, rotation, flip, and style preset controls for the avatar crop editor. */
export const AvatarCropControls: React.FC<AvatarCropControlsProps> = ({
  imgLoaded,
  disabled,
  isEdited,
  transform,
  updateClampedTransform,
  setTransform,
  onReset,
}) => (
  <>
    {/* Sliders: Zoom & Brightness */}
    <div className="space-y-2.5 bg-[#FAFAFA] border border-zinc-200 rounded-xl p-3">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => updateClampedTransform((p) => ({ ...p, zoom: p.zoom - 0.15 }))}
          disabled={!imgLoaded || transform.zoom <= MIN_AVATAR_ZOOM || disabled}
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
          disabled={!imgLoaded || disabled}
          aria-label="Zoom level"
          className="flex-1 h-1.5 bg-zinc-300 rounded-lg appearance-none cursor-pointer accent-black"
        />
        <button
          type="button"
          onClick={() => updateClampedTransform((p) => ({ ...p, zoom: p.zoom + 0.15 }))}
          disabled={!imgLoaded || transform.zoom >= MAX_AVATAR_ZOOM || disabled}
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
          disabled={!imgLoaded || disabled}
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
          disabled={!imgLoaded || disabled}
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
          disabled={!imgLoaded || disabled}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-800 hover:text-black disabled:opacity-40"
          title="Rotate 90° right"
        >
          <RotateCw className="w-3 h-3" />
          <span>+90°</span>
        </button>
        <button
          type="button"
          onClick={() => setTransform((p) => ({ ...p, flipH: !p.flipH }))}
          disabled={!imgLoaded || disabled}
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
        onClick={onReset}
        disabled={!imgLoaded || !isEdited || disabled}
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
              disabled={!imgLoaded || disabled}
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
  </>
);

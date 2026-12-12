export type AvatarFilterPreset = 'original' | 'crisp' | 'warm' | 'bw' | 'vivid';

export interface AvatarCropTransform {
  offsetX: number;
  offsetY: number;
  zoom: number;
  rotationDeg: number; // 0 | 90 | 180 | 270
  flipH: boolean;
  filterId: AvatarFilterPreset;
  brightnessPct?: number; // 80..120 (default 100)
}

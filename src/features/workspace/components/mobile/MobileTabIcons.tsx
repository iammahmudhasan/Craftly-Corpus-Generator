import React from 'react';

/**
 * Bottom-bar icons on a 24px grid, drawn in pairs: outlined when the tab is
 * idle, filled when it is selected (the Material 3 navigation-bar pattern).
 */
export interface TabIconProps {
  active: boolean;
  className?: string;
}

type IconShape = (active: boolean) => React.ReactNode;

const Svg: React.FC<TabIconProps & { shape: IconShape }> = ({ active, className, shape }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    {shape(active)}
  </svg>
);

/**
 * Inner details on a filled icon take the surface colour so they stay
 * readable; a dark surface sets `--tab-icon-detail` to its own colour.
 */
const detail = (active: boolean) => (active ? 'var(--tab-icon-detail, white)' : 'currentColor');

const homeShape: IconShape = (active) => (
  <path
    d="M3.75 10.4 11.4 4.3a1 1 0 0 1 1.2 0l7.65 6.1V19a1.5 1.5 0 0 1-1.5 1.5h-3.5v-5.25a1 1 0 0 0-1-1h-4.5a1 1 0 0 0-1 1v5.25h-3.5A1.5 1.5 0 0 1 3.75 19z"
    fill={active ? 'currentColor' : 'none'}
  />
);

const workShape: IconShape = (active) => (
  <>
    <path d="M8.75 7.25V5.6c0-.88.72-1.6 1.6-1.6h3.3c.88 0 1.6.72 1.6 1.6v1.65" />
    <rect x="3.25" y="7.25" width="17.5" height="12.75" rx="3.25" fill={active ? 'currentColor' : 'none'} />
    <path d="M3.6 12.1c5.4 2.1 11.4 2.1 16.8 0" stroke={detail(active)} strokeWidth={1.5} />
  </>
);

const WINDOWS: Array<[number, number]> = [
  [7.25, 7], [10.25, 7], [7.25, 10.5], [10.25, 10.5], [7.25, 14], [10.25, 14], [16.5, 13], [16.5, 16.25],
];

const departmentShape: IconShape = (active) => (
  <>
    <path d="M14 9.5h4.5A1.5 1.5 0 0 1 20 11v9.5h-6z" fill={active ? 'currentColor' : 'none'} />
    <rect x="4" y="3.5" width="10" height="17" rx="1.5" fill={active ? 'currentColor' : 'none'} />
    <path d="M2.75 20.5h18.5" />
    {WINDOWS.map(([x, y]) => (
      <rect key={`${x}-${y}`} x={x} y={y} width="1.5" height="1.5" rx="0.4" fill={detail(active)} stroke="none" />
    ))}
  </>
);

const CHAT_DOTS = [8.4, 12, 15.6];

const chatShape: IconShape = (active) => (
  <>
    <path
      d="M12 3.75c4.7 0 8.25 3.2 8.25 7.25S16.7 18.25 12 18.25c-1.03 0-2.02-.15-2.93-.43l-3.68 1.75a.6.6 0 0 1-.84-.66l.62-3.1C4.2 14.6 3.75 12.9 3.75 11c0-4.05 3.55-7.25 8.25-7.25z"
      fill={active ? 'currentColor' : 'none'}
    />
    {CHAT_DOTS.map((cx) => (
      <circle key={cx} cx={cx} cy="11" r="1.1" fill={detail(active)} stroke="none" />
    ))}
  </>
);

export const HomeTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={homeShape} />;
export const WorkTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={workShape} />;
export const DepartmentTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={departmentShape} />;
export const ChatTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={chatShape} />;

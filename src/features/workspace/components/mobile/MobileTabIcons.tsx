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

/** Inner details turn white on a filled icon so they stay readable. */
const detail = (active: boolean) => (active ? 'white' : 'currentColor');

const homeShape: IconShape = (active) => (
  <path
    d="M3.75 10.4 11.4 4.3a1 1 0 0 1 1.2 0l7.65 6.1V19a1.5 1.5 0 0 1-1.5 1.5h-3.5v-5.25a1 1 0 0 0-1-1h-4.5a1 1 0 0 0-1 1v5.25h-3.5A1.5 1.5 0 0 1 3.75 19z"
    fill={active ? 'currentColor' : 'none'}
  />
);

const workShape: IconShape = (active) => (
  <>
    <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
    <rect x="3.25" y="7" width="17.5" height="13" rx="2.5" fill={active ? 'currentColor' : 'none'} />
    <path d="M3.5 12.25h17" stroke={detail(active)} strokeWidth={1.5} />
    <rect x="10.5" y="11" width="3" height="2.5" rx="0.75" fill={active ? 'currentColor' : 'white'} stroke={detail(active)} strokeWidth={1.4} />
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

const chatShape: IconShape = (active) => (
  <>
    <path
      d="M4 6a2.5 2.5 0 0 1 2.5-2.5h11A2.5 2.5 0 0 1 20 6v8.5a2.5 2.5 0 0 1-2.5 2.5H9.25l-4.4 3.4a.5.5 0 0 1-.85-.4z"
      fill={active ? 'currentColor' : 'none'}
    />
    <path d="M8.25 8.75h7.5M8.25 12.25h4.5" stroke={detail(active)} strokeWidth={1.6} />
  </>
);

export const HomeTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={homeShape} />;
export const WorkTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={workShape} />;
export const DepartmentTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={departmentShape} />;
export const ChatTabIcon: React.FC<TabIconProps> = (p) => <Svg {...p} shape={chatShape} />;

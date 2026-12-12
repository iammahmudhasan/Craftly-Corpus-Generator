export function buildSmoothSplinePaths(
  values: number[],
  width: number,
  height: number,
  padY = 16
): { linePath: string; areaPath: string } {
  const safeValues = values.length >= 2 ? values : [50, 50, 50, 50, 50, 50];
  const maxIdx = Math.max(1, safeValues.length - 1);
  const usableH = Math.max(20, height - padY * 2);

  const coords = safeValues.map((val, idx) => {
    const x = (idx / maxIdx) * width;
    const clamped = Math.max(0, Math.min(100, val));
    const y = padY + ((100 - clamped) / 100) * usableH;
    return { x, y };
  });

  let line = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    line += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const area = `${line} L ${width.toFixed(2)} ${height.toFixed(2)} L 0 ${height.toFixed(2)} Z`;
  return { linePath: line, areaPath: area };
}

export function buildHomeStatusBullets(metrics: {
  activeDays30Count: number;
  totalTaskDays: number;
  totalActiveUploads: number;
  totalSubmittedTasks: number;
}): string[] {
  const bullets: string[] = [];
  if (metrics.activeDays30Count >= 5) {
    bullets.push(
      `Attendance rhythm shows steady activity across ${metrics.activeDays30Count} day(s).`
    );
  } else {
    bullets.push('Attendance rhythm needs more consistency.');
  }

  if (metrics.totalTaskDays >= 5) {
    bullets.push(
      `Task evidence is verified across ${metrics.totalTaskDays} active completion day(s).`
    );
  } else {
    bullets.push('Task evidence needs more verified days.');
  }

  if (metrics.totalActiveUploads > 0 || metrics.totalSubmittedTasks > 0) {
    bullets.push('Workspace Work submissions and Training pipeline sync are active.');
  } else {
    bullets.push('Workspace modules and Training Corpus Generator are ready.');
  }
  return bullets;
}

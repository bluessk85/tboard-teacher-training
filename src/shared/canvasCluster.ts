export type ClusterBox = { x: number; y: number; w: number; h: number };

/** Boxes whose centers sit nearest the busiest spot. O(n²); fine for a class canvas. */
export function densestCluster(boxes: readonly ClusterBox[], radius = 720): ClusterBox[] {
  if (boxes.length <= 1) return [...boxes];
  const centers = boxes.map((b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }));
  const r2 = radius * radius;
  let best = 0;
  let bestCount = -1;
  for (let i = 0; i < centers.length; i++) {
    let n = 0;
    for (let j = 0; j < centers.length; j++) {
      const dx = centers[i].x - centers[j].x;
      const dy = centers[i].y - centers[j].y;
      if (dx * dx + dy * dy <= r2) n++;
    }
    if (n > bestCount) {
      bestCount = n;
      best = i;
    }
  }
  const c = centers[best];
  return boxes.filter((_, j) => {
    const dx = centers[j].x - c.x;
    const dy = centers[j].y - c.y;
    return dx * dx + dy * dy <= r2;
  });
}

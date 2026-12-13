// Menu sales as an isometric block treemap: area and height follow the chosen metric,
// dark tops sold more units this week than last, light tops sold fewer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Edges } from '@react-three/drei';
import { BoxGeometry, MeshBasicMaterial, Vector3, type Group, type OrthographicCamera } from 'three';

export type Tile = { id: string; name: string; value: number; trend: number | null; other?: boolean };
type Rect = { x: number; y: number; w: number; h: number };

const WIDTH = 14;
const DEPTH = 9;
const GAP = 0.09;

/** Squarified treemap (Bruls, Huizing, van Wijk): rows laid along the short side keep tiles close to square. */
export function squarify(tiles: Tile[], rect: Rect): (Tile & Rect)[] {
  const total = tiles.reduce((sum, t) => sum + t.value, 0);
  if (!total) return [];
  const scale = (rect.w * rect.h) / total;
  const items = tiles.map((t) => ({ tile: t, area: t.value * scale })).sort((a, b) => b.area - a.area);
  const out: (Tile & Rect)[] = [];
  let free = { ...rect };
  let row: typeof items = [];
  const worst = (r: typeof items, side: number) => {
    const sum = r.reduce((s, i) => s + i.area, 0);
    const max = Math.max(...r.map((i) => i.area));
    const min = Math.min(...r.map((i) => i.area));
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
  };
  const place = (r: typeof items) => {
    const sum = r.reduce((s, i) => s + i.area, 0);
    if (free.w >= free.h) {
      const w = sum / free.h;
      let y = free.y;
      for (const i of r) { const h = i.area / w; out.push({ ...i.tile, x: free.x, y, w, h }); y += h; }
      free = { x: free.x + w, y: free.y, w: free.w - w, h: free.h };
    } else {
      const h = sum / free.w;
      let x = free.x;
      for (const i of r) { const w = i.area / h; out.push({ ...i.tile, x, y: free.y, w, h }); x += w; }
      free = { x: free.x, y: free.y + h, w: free.w, h: free.h - h };
    }
  };
  for (const item of items) {
    const side = Math.min(free.w, free.h);
    if (!row.length || worst([...row, item], side) <= worst(row, side)) row.push(item);
    else { place(row); row = [item]; }
  }
  if (row.length) place(row);
  return out;
}

const ORIGIN = new Vector3(0.6, -1.1, 0.2);
const dims = (tile: Tile & Rect, max: number) => ({
  height: 0.18 + 2.1 * Math.sqrt(max ? tile.value / max : 0),
  w: Math.max(0.05, tile.w - GAP), d: Math.max(0.05, tile.h - GAP),
});
const center = (tile: Tile & Rect) => [tile.x + tile.w / 2 - WIDTH / 2, tile.y + tile.h / 2 - DEPTH / 2] as const;
type Placed = { id: string; x: number; y: number; width: number; height: number };

/** Projects each block's top face to screen pixels once the camera is fitted, so labels can live in the page. */
function Project({ laid, max, onPlaced }: { laid: (Tile & Rect)[]; max: number; onPlaced: (p: Placed[]) => void }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      camera.updateMatrixWorld();
      const v = new Vector3();
      const toScreen = (x: number, y: number, z: number) => {
        v.set(x, y, z).add(ORIGIN).project(camera);
        return [(v.x + 1) / 2 * size.width, (1 - v.y) / 2 * size.height] as const;
      };
      onPlaced(laid.map((tile) => {
        const { height, w, d } = dims(tile, max);
        const [cx, cz] = center(tile);
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => toScreen(cx + sx * w / 2, height, cz + sz * d / 2));
        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        const [x, y] = toScreen(cx, height, cz);
        return { id: tile.id, x, y, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
      }));
    });
    return () => cancelAnimationFrame(id);
  }, [camera, size.width, size.height, laid, max, onPlaced]);
  return null;
}

// One geometry, scaled per block. Face order: +x, -x, +y (top), -y, +z, -z.
const unit = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const palette = {
  up: { top: '#2e7d4f', top2: '#3a8f5c', side: '#256843', front: '#1f5a3a', edge: '#5aa77a', text: '#ffffff', muted: 'rgba(255,255,255,0.8)' },
  down: { top: '#f6dcd8', top2: '#fbeae7', side: '#e6bcb5', front: '#efcbc5', edge: '#c0392b', text: '#7a1f16', muted: 'rgba(122,31,22,0.75)' },
  other: { top: '#f7f7f7', top2: '#ffffff', side: '#dadada', front: '#e8e8e8', edge: '#9a9a9a', text: '#686868', muted: '#686868' },
};

function Fit() {
  const { camera, size, invalidate } = useThree();
  useEffect(() => {
    const ortho = camera as OrthographicCamera;
    ortho.zoom = Math.min(size.width / (WIDTH * 1.32), size.height / (DEPTH * 1.32));
    ortho.lookAt(0, 0, 0);
    ortho.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, invalidate]);
  return null;
}

function Block({ tile, max, delay, rise, active, onHover }: {
  tile: Tile & Rect; max: number; delay: number; rise: boolean; active: boolean;
  onHover: (id: string | null) => void;
}) {
  const group = useRef<Group>(null);
  const born = useRef<number | null>(null);
  const tone = tile.other ? palette.other : (tile.trend ?? 0) >= 0 ? palette.up : palette.down;
  const { height, w, d } = dims(tile, max);
  const materials = useMemo(() => [tone.side, tone.side, active ? tone.top2 : tone.top, tone.side, tone.front, tone.front]
    .map((color) => new MeshBasicMaterial({ color })), [tone, active]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);

  useFrame(({ clock, invalidate }) => {
    const g = group.current;
    if (!g) return;
    if (born.current === null) born.current = clock.elapsedTime;
    const t = rise ? Math.min(1, Math.max(0, (clock.elapsedTime - born.current - delay) / 0.8)) : 1;
    const eased = t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
    g.scale.y = Math.max(0.001, eased);
    const lift = active ? 0.22 : 0;
    g.position.y += (lift - g.position.y) * 0.25;
    if (t < 1 || Math.abs(lift - g.position.y) > 0.002) invalidate();
  });

  const [cx, cz] = center(tile);
  return (
    <group position={[cx, 0, cz]}>
      <group ref={group}>
        <mesh geometry={unit} material={materials} scale={[w, height, d]}
          onPointerOver={(e) => { e.stopPropagation(); onHover(tile.id); }} onPointerOut={() => onHover(null)}>
          <Edges geometry={unit} color={tone.edge} transparent opacity={tile.other ? 0.6 : 0.9} />
        </mesh>
      </group>
    </group>
  );
}

export function SalesBlocks({ tiles, hovered, onHover, label, rise }: {
  tiles: Tile[]; hovered: string | null; onHover: (id: string | null) => void; label: (tile: Tile) => string; rise: boolean;
}) {
  const laid = useMemo(() => squarify(tiles, { x: 0, y: 0, w: WIDTH, h: DEPTH }), [tiles]);
  const max = Math.max(0, ...tiles.filter((t) => !t.other).map((t) => t.value));
  const [placed, setPlaced] = useState<Placed[]>([]);
  const byId = useMemo(() => new Map(laid.map((t, i) => [t.id, { tile: t, i }])), [laid]);
  return (
    <div className="relative size-full">
      <Canvas orthographic frameloop="demand" dpr={[1, 1.75]} camera={{ position: [-10, 13, 11], zoom: 40, near: -100, far: 200 }}
        gl={{ antialias: true, alpha: true, stencil: false }} onPointerMissed={() => onHover(null)} aria-hidden>
        <Fit />
        <Project laid={laid} max={max} onPlaced={setPlaced} />
        <group position={ORIGIN}>
          {laid.map((tile, i) => <Block key={tile.id} tile={tile} max={max} delay={i * 0.03} rise={rise}
            active={hovered === tile.id} onHover={onHover} />)}
        </group>
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {placed.map((p) => {
          const entry = byId.get(p.id);
          if (!entry || p.width < 70 || p.height < 30) return null;
          const { tile, i } = entry;
          const tone = tile.other ? palette.other : (tile.trend ?? 0) >= 0 ? palette.up : palette.down;
          const roomy = p.width > 104 && p.height > 52;
          const sub = label(tile);
          return <div key={p.id} className="absolute text-center leading-tight whitespace-nowrap transition-[opacity,translate] duration-300"
            style={{ left: p.x, top: p.y, color: tone.text, transform: 'translate(-50%, -50%)', translate: hovered === p.id ? '0 -7px' : '0 0',
              maxWidth: p.width * 0.64, opacity: 1, animation: rise ? `label-in 400ms ${300 + i * 30}ms both` : undefined }}>
            <div className={roomy ? 'overflow-hidden text-[12px] font-semibold text-ellipsis' : 'overflow-hidden text-[10.5px] font-semibold text-ellipsis'}>{tile.name}</div>
            {roomy && sub && <div className="text-[11px] tnum" style={{ color: tone.muted }}>{sub}</div>}
          </div>;
        })}
      </div>
    </div>
  );
}

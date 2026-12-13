import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, Line, MapControls } from '@react-three/drei';
import { cubicBezier } from 'motion';
import { useReducedMotion } from 'motion/react';
import {
  BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, PointsMaterial, SRGBColorSpace, DoubleSide, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, Plane, Raycaster, RingGeometry, ShaderMaterial, Vector2, Vector3, type Group,
} from 'three';
import type { MapControls as MapControlsImpl, Line2 as Line2Type } from 'three-stdlib';
import { buildTile, tileOrder } from './buildCity';
import { CityOverview } from './CityOverview';
import { cityCameraFar } from '@/lib/city-overview';
import { streets, intensity, type DayType } from '@/lib/traffic';
import { MILE } from '@/lib/geo';
import { Photo } from '@/components/ui/photo';

export type MapMarker = { id: string; position: [number, number]; title: string; detail: string; logo?: string; photo?: string; active?: boolean; muted?: boolean; dimmed?: boolean; hidden?: boolean; fresh?: boolean };

type Props = {
  ringCenter: [number, number];
  radius: number;
  onRadiusChange?: (metres: number) => void;
  onRadiusCommit?: (metres: number) => void;
  radiusLabel?: string;
  traffic?: { day: DayType; hour: number } | null;
  people?: { day: DayType; hour: number; onCount: (count: number) => void } | null;
  shopLabel?: string;
  live?: boolean;
  you?: [number, number] | null;
  markers?: MapMarker[];
  onSelect?: (id: string) => void;
  route?: [number, number][] | null;
  /** Legs of `route` (walk, bike, subway, bus) to style each part; without them the route draws as one walk. */
  routeLegs?: RouteLeg[] | null;
  /** Walking minutes to every street point (from walkMinutesFrom); shades streets in 5-minute bands. */
  walkTimes?: Float32Array[] | null;
  /** Dot quiet stretches inside the circle. */
  deadSpots?: boolean;
  /** Pulse customers to draw as dots, in scene coordinates. */
  customers?: [number, number][];
  /** Short text shown above each customer, same order as `customers` (e.g. walk minutes). */
  customerLabels?: string[];
  /** Customers outside the circle, drawn faded (same order as `customers`). */
  customerOutside?: boolean[];
  /** How far the camera may pull back, in metres. */
  maxZoomOut?: number;
  /** Initial camera framing radius; independent of the editable discovery ring. */
  overviewRadius?: number;
  /** Remembers the camera under this key, so leaving and returning to a view keeps where the person was looking. */
  viewKey?: string;
  className?: string;
  paused?: boolean;
  children?: ReactNode;
};

const REACH = 2000;
const uniformsShared = { uCenter: { value: [0, 0] as [number, number] }, uRadius: { value: 800 }, uViewScale: { value: 1 } };

const buildingMaterial = new ShaderMaterial({
  uniforms: { ...uniformsShared, uReveal: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vNormal; varying float vDepth;
    void main() {
      vec3 p = vec3(position.x, position.y * 0.45, position.z);
      vWorld = p; vNormal = normal;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec2 uCenter; uniform float uRadius; uniform float uViewScale;
    varying vec3 vWorld; varying vec3 vNormal; varying float vDepth;
    void main() {
      vec3 n = normalize(vNormal);
      float roof = step(0.5, n.y);
      float side = 0.55 + 0.45 * abs(dot(n.xz, normalize(vec2(0.6, 0.8))));
      float height = clamp(vWorld.y / 60.0, 0.0, 1.0);
      float inside = smoothstep(uRadius + 6.0, uRadius - 6.0, length(vWorld.xz - uCenter));
      // Charcoal massing that dissolves into mist: with distance, toward street level, outside the radius.
      float shade = mix(0.6 + 0.05 * height, 0.74, roof) * (0.9 + 0.1 * side);
      float distanceFog = smoothstep(900.0 * uViewScale, 4200.0 * uViewScale, vDepth);
      float groundMist = (1.0 - clamp(vWorld.y / 16.0, 0.0, 1.0)) * 0.3;
      float edge = smoothstep(1800.0, 3000.0, length(vWorld.xz)) * 0.12;
      float fog = clamp(distanceFog * 0.35 + groundMist * 0.5 + edge, 0.0, 0.7);
      fog = mix(min(0.7, fog + 0.12), fog * 0.55, inside);
      gl_FragColor = vec4(vec3(mix(shade, 0.9, fog)), 1.0);
    }`,
});

function Buildings() {
  const invalidate = useThree((state) => state.invalidate);
  const group = useRef<Group>(null);
  useEffect(() => {
    let cancelled = false;
    const meshes: Mesh[] = [];
    const queue = tileOrder();
    const step = () => {
      if (cancelled || !queue.length) return;
      const started = performance.now();
      while (queue.length && performance.now() - started < 4) {
        const mesh = new Mesh(buildTile(queue.shift()!), buildingMaterial);
        mesh.frustumCulled = true;
        group.current?.add(mesh);
        meshes.push(mesh);
      }
      invalidate();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return () => {
      cancelled = true;
      for (const mesh of meshes) { mesh.geometry.dispose(); mesh.removeFromParent(); }
    };
  }, []);
  return <group ref={group} />;
}

/** Street ribbons from the DOT demand layer. Width and brightness follow demand x hour when traffic is on. */
function Streets({ level, heat, walkTimes, deadSpots }: { level: number; heat: boolean; walkTimes?: Float32Array[] | null; deadSpots?: boolean }) {
  const { geometry, refs } = useMemo(() => {
    let segments = 0;
    for (const street of streets) segments += street.points.length / 2 - 1;
    const position = new Float32Array(segments * 4 * 3), offset = new Float32Array(segments * 4 * 2), weight = new Float32Array(segments * 4);
    const index = new Uint32Array(segments * 6);
    const refs = new Uint32Array(segments * 4 * 2); // street, point for each vertex
    let v = 0, i = 0;
    for (let si = 0; si < streets.length; si++) {
      const street = streets[si];
      const p = street.points;
      for (let k = 2; k < p.length; k += 2) {
        const ax = p[k - 2], az = p[k - 1], bx = p[k], bz = p[k + 1];
        const length = Math.hypot(bx - ax, bz - az) || 1;
        const ox = -(bz - az) / length, oz = (bx - ax) / length;
        const base = v;
        for (const [x, z, side, end] of [[ax, az, 1, 0], [ax, az, -1, 0], [bx, bz, -1, 1], [bx, bz, 1, 1]]) {
          refs[v * 2] = si; refs[v * 2 + 1] = k / 2 - 1 + end;
          position.set([x, 0.4, z], v * 3);
          offset.set([ox * side, oz * side], v * 2);
          weight[v] = street.weight;
          v++;
        }
        index.set([base, base + 1, base + 2, base, base + 2, base + 3], i);
        i += 6;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    g.setAttribute('offset', new BufferAttribute(offset, 2));
    g.setAttribute('weight', new BufferAttribute(weight, 1));
    g.setAttribute('minutes', new BufferAttribute(new Float32Array(segments * 4).fill(99), 1));
    g.setIndex(new BufferAttribute(index, 1));
    g.computeBoundingSphere();
    return { geometry: g, refs };
  }, []);
  useEffect(() => {
    if (!walkTimes) return;
    const attribute = geometry.getAttribute('minutes') as BufferAttribute;
    const out = attribute.array as Float32Array;
    for (let v = 0; v < out.length; v++) out[v] = walkTimes[refs[v * 2]]?.[refs[v * 2 + 1]] ?? 99;
    attribute.needsUpdate = true;
  }, [walkTimes, geometry, refs]);
  const material = useMemo(() => new ShaderMaterial({
    uniforms: { ...uniformsShared, uLevel: { value: level }, uHeat: { value: heat ? 1 : 0 }, uIso: { value: 0 }, uDead: { value: 0 } },
    transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec2 offset; attribute float weight; attribute float minutes;
      uniform float uLevel; uniform float uHeat; uniform float uIso;
      varying float vWeight; varying vec2 vXZ; varying float vMinutes;
      void main() {
        float flow = weight * uLevel;
        float width = mix(mix(1.8, 1.6 + 5.0 * flow * flow + 1.5 * flow, uHeat), 3.2, uIso);
        vMinutes = minutes;
        vec3 p = position + vec3(offset.x, 0.0, offset.y) * width;
        vWeight = flow; vXZ = p.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uCenter; uniform float uRadius; uniform float uHeat; uniform float uIso; uniform float uDead;
      varying float vWeight; varying vec2 vXZ; varying float vMinutes;
      void main() {
        float inside = smoothstep(uRadius + 4.0, uRadius - 4.0, length(vXZ - uCenter));
        if (uIso > 0.5) {
          // 5-minute walking bands from the shop: darkest is closest.
          float band = clamp(floor(vMinutes / 5.0), 0.0, 4.0);
          float shade = band * 0.17;
          float a = mix(0.18, 0.85, inside) * (vMinutes > 60.0 ? 0.0 : 1.0);
          if (uDead > 0.5 && inside > 0.5 && vWeight < 0.12 && fract((vXZ.x + vXZ.y) * 0.09) > 0.5) discard;
          gl_FragColor = vec4(vec3(shade), a);
          return;
        }
        if (uDead > 0.5 && inside > 0.5 && vWeight < 0.12 && fract((vXZ.x + vXZ.y) * 0.09) > 0.5) discard;
        float alpha = mix(0.12, 0.05 + 0.45 * vWeight, uHeat) * mix(0.4, 1.0, inside);
        alpha *= smoothstep(${REACH.toFixed(1)}, ${(REACH * 0.55).toFixed(1)}, length(vXZ));
        gl_FragColor = vec4(vec3(0.0), alpha);
      }`,
  }), []);
  useEffect(() => {
    material.uniforms.uLevel.value = level; material.uniforms.uHeat.value = heat ? 1 : 0;
    material.uniforms.uIso.value = walkTimes ? 1 : 0; material.uniforms.uDead.value = deadSpots ? 1 : 0;
  }, [level, heat, walkTimes, deadSpots, material]);
  return <mesh geometry={geometry} material={material} frustumCulled={false} />;
}

/** Pedestrians walking the demand network; density follows the hour. Reports how many are in the ring. */
const MAX_PEOPLE = 800;
const PEOPLE_SCALE = 5;
function People({ level, center, radius, onCount }: { level: number; center: [number, number]; radius: number; onCount: (n: number) => void }) {
  const mesh = useRef<InstancedMesh>(null);
  const agents = useMemo(() => {
    const pool = streets.filter((s) => Math.hypot(s.mid[0], s.mid[1]) < REACH * 0.85);
    const weights = pool.map((s) => s.weight * s.weight * s.length);
    const total = weights.reduce((a, b) => a + b, 0);
    return Array.from({ length: MAX_PEOPLE }, (_, i) => {
      let pick = ((i * 0.618034) % 1) * total, k = 0;
      while (pick > weights[k] && k < pool.length - 1) pick -= weights[k++];
      const street = pool[k];
      return { street, segment: 0, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, speed: 1.1 + Math.random() * 0.6, x: 0, z: 0 };
    });
  }, []);
  const matrix = useMemo(() => new Matrix4(), []);
  const last = useRef(0);
  const reduced = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  useFrame((state, delta) => {
    if (!mesh.current) return;
    const active = Math.round(MAX_PEOPLE * Math.min(1, level));
    const pace = reduced ? 0 : Math.min(delta, 0.05) * 7;
    let inside = 0;
    for (let i = 0; i < MAX_PEOPLE; i++) {
      const a = agents[i];
      const p = a.street.points;
      const segments = p.length / 2 - 1;
      const ax = p[a.segment * 2], az = p[a.segment * 2 + 1], bx = p[a.segment * 2 + 2], bz = p[a.segment * 2 + 3];
      const length = Math.hypot(bx - ax, bz - az) || 1;
      a.t += (a.dir * a.speed * pace) / length;
      if (a.t > 1) { if (a.segment < segments - 1) { a.segment++; a.t = 0; } else { a.t = 1; a.dir = -1; } }
      if (a.t < 0) { if (a.segment > 0) { a.segment--; a.t = 1; } else { a.t = 0; a.dir = 1; } }
      const side = (i % 2 ? 1 : -1) * 2.6;
      a.x = ax + (bx - ax) * a.t + (-(bz - az) / length) * side;
      a.z = az + (bz - az) * a.t + ((bx - ax) / length) * side;
      const visible = i < active;
      matrix.makeScale(visible ? 1 : 0, 1, visible ? 1 : 0).setPosition(a.x, 1.2, a.z);
      mesh.current.setMatrixAt(i, matrix);
      if (visible && Math.hypot(a.x - center[0], a.z - center[1]) <= radius) inside++;
    }
    mesh.current.instanceMatrix.needsUpdate = true;
    if (state.clock.elapsedTime - last.current > 0.5) { last.current = state.clock.elapsedTime; onCount(inside * PEOPLE_SCALE); }
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, MAX_PEOPLE]} frustumCulled={false}>
      <circleGeometry args={[2.4, 10]} />
      <meshBasicMaterial color="#000000" transparent opacity={0.75} />
    </instancedMesh>
  );
}

/** Pulse customers: a person glyph in a white disc, always facing the camera. One draw call. */
function personTexture() {
  const size = 96, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(48, 48, 44, 0, Math.PI * 2); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#000000'; g.stroke();
  g.fillStyle = '#000000';
  g.beginPath(); g.arc(48, 36, 13, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(24, 74); g.quadraticCurveTo(24, 52, 48, 52); g.quadraticCurveTo(72, 52, 72, 74); g.closePath(); g.fill();
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
let customerMaterial: PointsMaterial | null = null;
let farMaterial: PointsMaterial | null = null;
function Customers({ points, outside }: { points: [number, number][]; outside?: boolean[] }) {
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(points.flatMap(([x, z]) => [x, 6, z])), 3));
    return g;
  }, [points]);
  const far = useMemo(() => {
    if (!outside?.some(Boolean)) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(points.flatMap(([x, z], i) => (outside[i] ? [x, 6, z] : []))), 3));
    return g;
  }, [points, outside]);
  const near = useMemo(() => {
    if (!outside?.some(Boolean)) return geometry;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(points.flatMap(([x, z], i) => (outside[i] ? [] : [x, 6, z]))), 3));
    return g;
  }, [points, outside, geometry]);
  farMaterial ??= new PointsMaterial({ map: personTexture(), size: 20, sizeAttenuation: false, transparent: true, opacity: 0.35, alphaTest: 0.05, depthTest: false });
  customerMaterial ??= new PointsMaterial({ map: personTexture(), size: 26, sizeAttenuation: false, transparent: true, alphaTest: 0.2, depthTest: false });
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <>
      {far && <points geometry={far} material={farMaterial} renderOrder={11} frustumCulled={false} />}
      <points geometry={near} material={customerMaterial} renderOrder={12} frustumCulled={false} />
    </>
  );
}

const unitCircle = Array.from({ length: 181 }, (_, i) => {
  const a = (i / 180) * Math.PI * 2;
  return [Math.cos(a), 0, Math.sin(a)] as [number, number, number];
});

/** The radius: a hairline white circle with a faint fill and, when editable, a drag handle on its east edge. */
function RadiusRing({ center, radius, label, editable, onChange, onCommit, live, controls, angle }: {
  center: [number, number]; radius: number; label?: string; editable: boolean; live?: boolean; angle: React.MutableRefObject<number>;
  onChange?: (m: number) => void; onCommit?: (m: number) => void; controls: React.RefObject<MapControlsImpl | null>;
}) {
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState(false);
  const [near, setNear] = useState(false);
  const ripples = useRef<Group>(null);
  const draft = useRef(radius);
  const { gl, camera, invalidate } = useThree();
  const handle = useRef<Group>(null);
  const hit = useMemo(() => new RingGeometry(1, 2, 128).rotateX(-Math.PI / 2), []);
  const place = () => {
    handle.current?.position.set(Math.cos(angle.current) * radius, 1.5, Math.sin(angle.current) * radius);
    invalidate();
  };
  // The handle slides around the circle to sit nearest the pointer, so it is always in reach.
  useEffect(() => {
    if (!editable) return;
    const el = gl.domElement;
    const ray = new Raycaster(), ground = new Plane(new Vector3(0, 1, 0), 0), point = new Vector3(), ndc = new Vector2();
    let frame = 0, last: PointerEvent | null = null;
    const apply = () => {
      frame = 0;
      if (!last) return;
      const rect = el.getBoundingClientRect();
      ray.setFromCamera(ndc.set(((last.clientX - rect.left) / rect.width) * 2 - 1, -((last.clientY - rect.top) / rect.height) * 2 + 1), camera);
      if (!ray.ray.intersectPlane(ground, point)) return;
      setNear(Math.abs(Math.hypot(point.x - center[0], point.z - center[1]) - radius) < Math.max(45, radius * 0.1));
      angle.current = Math.atan2(point.z - center[1], point.x - center[0]);
      place();
    };
    const onMove = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || e.buttons) return; last = e; if (!frame) frame = requestAnimationFrame(apply); };
    el.addEventListener('pointermove', onMove);
    const onLeave = () => setNear(false);
    el.addEventListener('pointerleave', onLeave);
    return () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', onLeave); cancelAnimationFrame(frame); };
  }, [editable, center[0], center[1], radius, camera, gl]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(place, [radius]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const position = hit.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const angle = (i % 129) / 128 * Math.PI * 2;
      const r = i < 129 ? Math.max(1, radius - 26) : radius + 26;
      position.setXYZ(i, Math.cos(angle) * r, 0, -Math.sin(angle) * r);
    }
    position.needsUpdate = true;
    hit.computeBoundingSphere();
  }, [hit, radius]);
  useEffect(() => () => hit.dispose(), [hit]);

  useEffect(() => { gl.domElement.style.cursor = dragging ? 'grabbing' : hover && editable ? 'grab' : ''; }, [dragging, hover, editable, gl]);
  useFrame((state) => {
    if (!ripples.current) return;
    ripples.current.children.forEach((child, i) => {
      const t = ((state.clock.elapsedTime / 3.2) + i / 3) % 1;
      child.scale.setScalar(Math.max(0.001, t * radius));
      ((child as Mesh).material as MeshBasicMaterial).opacity = live ? (1 - t) * 0.5 : 0;
    });
  });

  // Dragging works in screen space: window listeners, a ray from the camera, and the ground plane.
  const begin = (event: ThreeEvent<PointerEvent>) => {
    if (!editable) return;
    event.stopPropagation();
    event.nativeEvent.preventDefault();
    if (controls.current) controls.current.enabled = false;
    setDragging(true);
    draft.current = radius;
    const ray = new Raycaster();
    const ground = new Plane(new Vector3(0, 1, 0), 0);
    const hitPoint = new Vector3();
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      const rect = gl.domElement.getBoundingClientRect();
      ray.setFromCamera(new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
      if (!ray.ray.intersectPlane(ground, hitPoint)) return;
      draft.current = Math.min(MILE * 1.5, Math.max(MILE * 0.1, Math.hypot(hitPoint.x - center[0], hitPoint.z - center[1])));
      angle.current = Math.atan2(hitPoint.z - center[1], hitPoint.x - center[0]);
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; onChange?.(draft.current); });
    };
    const onUp = () => {
      if (frame) cancelAnimationFrame(frame);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      setDragging(false);
      if (controls.current) controls.current.enabled = true;
      onCommit?.(draft.current);
    };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
  };

  return (
    <group position={[center[0], 0, center[1]]}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.6} scale={radius}>
        <circleGeometry args={[1, 128]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={dragging ? 0.34 : 0.22} depthWrite={false} />
      </mesh>
      <group ref={ripples} position-y={0.7}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation-x={-Math.PI / 2}>
            <ringGeometry args={[0.985, 1, 128]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0} depthWrite={false} side={DoubleSide} />
          </mesh>
        ))}
      </group>
      <group scale={radius} position-y={1}>
        <Line points={unitCircle} color="#000000" lineWidth={dragging || hover ? 6 : 4.5} transparent opacity={0.16} depthTest={false} renderOrder={9} />
        <Line points={unitCircle} color="#ffffff" lineWidth={dragging || hover ? 2.75 : 2} depthTest={false} renderOrder={10} />
      </group>
      {editable && (
        <>
          <mesh geometry={hit} position-y={1} onPointerDown={begin} onPointerOver={() => setHover(true)} onPointerOut={() => setHover(false)}>
            <meshBasicMaterial visible={false} />
          </mesh>
          <group ref={handle} visible={dragging || hover || near || (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)} position={[Math.cos(angle.current) * radius, 1.5, Math.sin(angle.current) * radius]}>
            <mesh rotation-x={-Math.PI / 2} renderOrder={11}>
              <circleGeometry args={[Math.max(17, radius * 0.027), 32]} />
              <meshBasicMaterial color="#000000" depthTest={false} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} onPointerDown={begin} onPointerOver={() => setHover(true)} onPointerOut={() => setHover(false)} renderOrder={12}>
              <circleGeometry args={[Math.max(14, radius * 0.022), 32]} />
              <meshBasicMaterial color="#ffffff" depthTest={false} />
            </mesh>
          </group>
        </>
      )}
    </group>
  );
}

/** Keeps a DOM label (rendered by CityMap, outside the canvas) next to the circle's handle. */
/** Positions one DOM label per customer above their icon each frame (labels live outside the canvas). */
function CustomerLabelTracker({ points, layer }: { points: [number, number][]; layer: React.RefObject<HTMLDivElement | null> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const el = layer.current;
    if (!el) return;
    const nodes = el.children;
    for (let i = 0; i < points.length && i < nodes.length; i++) {
      v.set(points[i][0], 6, points[i][1]).project(camera);
      const node = nodes[i] as HTMLElement;
      const inView = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      if (!node.textContent) continue;
      const display = inView ? '' : 'none';
      if (node.style.display !== display) node.style.display = display;
      if (inView) {
        const transform = `translate3d(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px, 0) translate(-50%, -205%)`;
        if (node.style.transform !== transform) node.style.transform = transform;
      }
    }
  });
  return null;
}

function RadiusLabelTracker({ center, radius, target, angle }: { center: [number, number]; radius: number; target: React.RefObject<HTMLDivElement | null>; angle: React.MutableRefObject<number> }) {
  const { camera, size } = useThree();
  const point = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const el = target.current;
    if (!el) return;
    point.set(center[0] + radius * Math.cos(angle.current), 2, center[1] + radius * Math.sin(angle.current)).project(camera);
    const visible = point.z < 1;
    const opacity = visible ? '1' : '0';
    const transform = `translate3d(${((point.x + 1) / 2) * size.width}px, ${((1 - point.y) / 2) * size.height}px, 0) translate(-50%, -150%)`;
    if (el.style.opacity !== opacity) el.style.opacity = opacity;
    if (el.style.transform !== transform) el.style.transform = transform;
  });
  return null;
}

/** Keeps a DOM label over a fixed point in the scene (labels live outside the canvas). */
function PointLabelTracker({ point, target }: { point: [number, number, number]; target: React.RefObject<HTMLDivElement | null> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const el = target.current;
    if (!el) return;
    v.set(point[0], point[1], point[2]).project(camera);
    el.style.opacity = v.z < 1 ? '1' : '0';
    el.style.transform = `translate3d(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px, 0) translate(-50%, -100%)`;
  });
  return null;
}

function Shop(_: { label?: string }) {
  return (
    <group>
      <mesh position={[0, 20, 0]}>
        <boxGeometry args={[2.5, 40, 2.5]} />
        <meshBasicMaterial color="#000000" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={1.4} renderOrder={11}>
        <ringGeometry args={[9, 12, 48]} />
        <meshBasicMaterial color="#000000" depthTest={false} />
      </mesh>
    </group>
  );
}

function You({ position }: { position: [number, number] }) {
  // A still halo: a pulsing one would keep the whole city re-rendering.
  return (
    <group position={[position[0], 2, position[1]]}>
      <mesh rotation-x={-Math.PI / 2} scale={30}>
        <circleGeometry args={[1, 40]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.1} depthWrite={false} depthTest={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.2} renderOrder={11}>
        <circleGeometry args={[14, 40]} />
        <meshBasicMaterial color="#ffffff" depthTest={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.3} renderOrder={12}>
        <circleGeometry args={[9, 40]} />
        <meshBasicMaterial color="#000000" depthTest={false} />
      </mesh>
    </group>
  );
}

/**
 * Shop pins. Their labels render into `layer`, a fixed DOM overlay, rather than drei's default target:
 * that default is re-read every render, and when it changes drei rebuilds each label's React root.
 * Under React 19 the old root's unmount is deferred, so the rebuild throws "removeChild" errors.
 */
function Markers({ markers, onSelect, layer }: { markers: MapMarker[]; onSelect?: (id: string) => void; layer: React.RefObject<HTMLDivElement | null> }) {
  return (
    <>
      {markers.map((marker) => (
        <group key={marker.id} position={[marker.position[0], 0, marker.position[1]]} visible={!marker.hidden}>
          <mesh rotation-x={-Math.PI / 2} position-y={1.2} renderOrder={11}>
            <circleGeometry args={[marker.active ? 9 : 7, 24]} />
            <meshBasicMaterial color="#000000" transparent opacity={marker.dimmed ? 0.08 : marker.muted ? 0.25 : 1} depthTest={false} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={1.3} renderOrder={12}>
            <circleGeometry args={[marker.active ? 6 : 4.5, 24]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={marker.dimmed ? 0.12 : 1} depthTest={false} />
          </mesh>
          <Html portal={layer as React.RefObject<HTMLElement>} position={[0, 4, 0]} center zIndexRange={[marker.active ? 40 : 25, 0]} style={{ visibility: marker.hidden ? 'hidden' : 'visible' }}>
            <button
              type="button" onClick={() => onSelect?.(marker.id)} aria-pressed={marker.active}
              tabIndex={marker.hidden ? -1 : 0} aria-hidden={marker.hidden || undefined}
              title={[marker.title, marker.detail].filter(Boolean).join(' · ')}
              style={{ opacity: marker.dimmed ? 0.14 : 1 }}
              className={`${marker.fresh ? 'animate-[marker-pop_520ms_cubic-bezier(0.16,1,0.3,1)] ' : ''}pointer-events-auto inline-flex w-max max-w-[240px] origin-bottom -translate-y-[calc(100%+8px)] items-center gap-1.5 overflow-hidden rounded-md px-2.5 py-2 text-[13px] leading-none font-semibold whitespace-nowrap shadow-lift ring-1 ring-rule transition-[background-color,color,opacity] duration-200 tnum ${marker.active ? 'bg-paper text-ink ring-2 ring-ink' : marker.muted ? 'bg-paper text-graphite' : 'bg-ink text-paper hover:bg-paper hover:text-ink'}`}
            >
              {marker.logo && <span className="inline-block size-4 shrink-0 rounded-[3px] bg-paper bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url(${marker.logo})` }} aria-hidden />}
              {marker.photo && <Photo id={marker.photo} alt="" className="size-7 shrink-0 rounded-[3px]" />}
              <span className="min-w-0 max-w-[180px] shrink-0 truncate">{marker.title}</span>{marker.detail && !['View shop', 'Bilt'].includes(marker.detail) && <span className={`min-w-0 max-w-[150px] flex-1 truncate text-[12px] font-medium ${marker.active || marker.muted ? 'text-slate' : 'text-fog'}`}>{marker.detail}</span>}
            </button>
          </Html>
        </group>
      ))}
    </>
  );
}


export type RouteLeg = { kind: 'walk' | 'subway' | 'bus' | 'bike'; points: [number, number][]; color?: string };

/**
 * A route, drawn on from start to end, with the camera easing to frame it. Walking legs are
 * dashed; bike, subway and bus legs are solid in their colour, with a ring where you board and alight a train or bus.
 */
function Route({ points, legs }: { points: [number, number][]; legs?: RouteLeg[] | null }) {
  const { controls, camera } = useThree() as unknown as { controls: MapControlsImpl | null; camera: import('three').PerspectiveCamera };
  const pieces = useMemo(() => {
    const source: RouteLeg[] = legs?.some((leg) => leg.points.length > 1) ? legs.filter((leg) => leg.points.length > 1) : [{ kind: 'walk', points }];
    let offset = 0;
    return source.map((leg) => {
      const line = leg.points.map(([x, z]) => [x, 3, z] as [number, number, number]);
      const piece = { ...leg, line, offset };
      offset += line.length - 1;
      return piece;
    });
  }, [points, legs]);
  const segments = pieces.reduce((sum, piece) => sum + piece.line.length - 1, 0);
  const target = useMemo(() => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of points) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, span: Math.max(maxX - minX, maxZ - minZ) };
  }, [points]);
  const started = useRef<number | null>(null);
  const outlines = useRef<(Line2Type | null)[]>([]);
  const strokes = useRef<(Line2Type | null)[]>([]);
  const destination = useRef<Mesh>(null);
  const draw = (count: number) => {
    pieces.forEach((piece, i) => {
      const n = Math.max(0, Math.min(piece.line.length - 1, count - piece.offset));
      for (const line of [outlines.current[i], strokes.current[i]]) {
        if (!line) continue;
        line.visible = n > 0;
        line.geometry.instanceCount = Math.max(1, n);
      }
    });
    if (destination.current) destination.current.visible = count >= segments;
  };
  useLayoutEffect(() => {
    started.current = null;
    draw(0);
  }, [pieces]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((state, delta) => {
    started.current ??= state.clock.elapsedTime;
    for (const line of strokes.current) {
      const material = line?.material as { dashed?: boolean; dashOffset: number } | undefined;
      if (material?.dashed) material.dashOffset -= delta * 22;
    }
    const t = Math.min(1, (state.clock.elapsedTime - started.current) / 0.9);
    const eased = 1 - Math.pow(1 - t, 3);
    draw(Math.ceil(eased * segments));
    const flying = state.clock.elapsedTime - started.current < 2.5;
    // Only this route's draw-on and camera move need frames; ask for the next one while they run.
    if (t < 1 || flying) state.invalidate();
    if (controls && flying) {
      const k = 1 - Math.exp(-Math.min(delta, 0.25) * 4);
      const offset = camera.position.clone().sub(controls.target);
      const want = Math.max(900, target.span * 2.4 + 500);
      offset.setLength(offset.length() + (want - offset.length()) * k);
      // Frame the route in the part of the map the store panel leaves visible (left of it).
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize().multiplyScalar(want * 0.2);
      controls.target.x += (target.x + right.x - controls.target.x) * k;
      controls.target.z += (target.z + right.z - controls.target.z) * k;
      camera.position.copy(controls.target).add(offset);
      controls.update();
    }
  });
  const end = pieces[pieces.length - 1].line.at(-1)!;
  return (
    <group>
      {pieces.map((piece, i) => piece.kind === 'walk' ? (
        <group key={i}>
          <Line ref={(line) => { outlines.current[i] = line as Line2Type | null; }} points={piece.line} color="#ffffff" lineWidth={11} depthTest={false} renderOrder={13} />
          <Line ref={(line) => { strokes.current[i] = line as Line2Type | null; }} points={piece.line} color="#000000" lineWidth={5} dashed dashSize={14} gapSize={9} depthTest={false} renderOrder={14} />
        </group>
      ) : (
        <group key={i}>
          <Line ref={(line) => { outlines.current[i] = line as Line2Type | null; }} points={piece.line} color="#ffffff" lineWidth={14} depthTest={false} renderOrder={13} />
          <Line ref={(line) => { strokes.current[i] = line as Line2Type | null; }} points={piece.line} color={piece.color ?? '#000000'} lineWidth={8} depthTest={false} renderOrder={14} />
          {piece.kind !== 'bike' && [piece.line[0], piece.line.at(-1)!].map((stop, k) => (
            <mesh key={k} rotation-x={-Math.PI / 2} position={[stop[0], 3, stop[2]]} renderOrder={15}>
              <ringGeometry args={[8, 15, 32]} />
              <meshBasicMaterial color={piece.color ?? '#000000'} depthTest={false} />
            </mesh>
          ))}
        </group>
      ))}
      <mesh ref={destination} rotation-x={-Math.PI / 2} position={[end[0], 3, end[2]]} renderOrder={16}>
        <ringGeometry args={[9, 17, 32]} />
        <meshBasicMaterial color="#000000" depthTest={false} />
      </mesh>
    </group>
  );
}

const cameraEase = cubicBezier(0.77, 0, 0.175, 1);
/** Last camera per view (see `viewKey`), kept for the page's lifetime. */
const savedViews = new Map<string, { position: Vector3; target: Vector3; focus: [number, number] }>();
function Rig({ focus, radius, overviewRadius = radius, controls, maxDistance, viewKey }: { focus: [number, number]; radius: number; overviewRadius?: number; controls: React.RefObject<MapControlsImpl | null>; maxDistance: number; viewKey?: string }) {
  const { camera, invalidate, gl } = useThree();
  const transition = useRef<{
    from: Vector3; to: Vector3; fromTarget: Vector3; toTarget: Vector3;
    started: number | null; damping: boolean;
  } | null>(null);
  const stopTransition = useCallback(() => {
    if (transition.current && controls.current) controls.current.enableDamping = transition.current.damping;
    transition.current = null;
  }, [controls]);
  const previousFocus = useRef<[number, number]>([focus[0], focus[1]]);
  /** Set once the mount framing (or saved view) is applied, so frames before it don't overwrite the saved view. */
  const placed = useRef(false);
  const moveToOverview = useCallback(() => {
    if (!controls.current) return;
    stopTransition();
    const control = controls.current;
    const distance = Math.min(maxDistance, Math.max(2400, overviewRadius * 3.1 + 900));
    const toTarget = new Vector3(focus[0], 0, focus[1]);
    const to = new Vector3(focus[0] - distance * 0.34, distance * 0.78, focus[1] + distance * 0.62);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      control.target.copy(toTarget);
      camera.position.copy(to);
      control.update();
    } else {
      const from = camera.position.clone(), fromTarget = control.target.clone();
      const damping = control.enableDamping;
      // Drain old gesture momentum, then restore the exact starting view before drawing.
      control.enableDamping = false;
      control.update();
      camera.position.copy(from);
      control.target.copy(fromTarget);
      control.update();
      transition.current = { from, to, fromTarget, toTarget, started: null, damping };
    }
    invalidate();
  }, [camera, controls, focus[0], focus[1], overviewRadius, maxDistance, invalidate, stopTransition]);
  useFrame(({ clock }) => {
    uniformsShared.uViewScale.value = Math.max(1, camera.position.y / 1600);
    const near = Math.min(700, Math.max(1, camera.position.y * 0.025));
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
    const move = transition.current;
    const control = controls.current;
    if (viewKey && control && placed.current) {
      const saved = savedViews.get(viewKey);
      if (saved) { saved.position.copy(camera.position); saved.target.copy(control.target); saved.focus = [focus[0], focus[1]]; }
      else savedViews.set(viewKey, { position: camera.position.clone(), target: control.target.clone(), focus: [focus[0], focus[1]] });
    }
    if (!move || !control) return;
    move.started ??= clock.elapsedTime;
    const progress = Math.min(1, (clock.elapsedTime - move.started) / 0.25);
    const eased = cameraEase(progress);
    camera.position.lerpVectors(move.from, move.to, eased);
    control.target.lerpVectors(move.fromTarget, move.toTarget, eased);
    control.update();
    if (progress === 1) stopTransition();
    else invalidate();
  });
  useEffect(() => {
    // Only on mount: re-framing when the radius or account state changes would fight the person.
    placed.current = true;
    const saved = viewKey ? savedViews.get(viewKey) : undefined;
    if (saved && saved.focus[0] === focus[0] && saved.focus[1] === focus[1]) {
      camera.position.copy(saved.position);
      controls.current?.target.copy(saved.target);
    } else {
      const distance = Math.min(maxDistance, overviewRadius * 3.1 + 900);
      camera.position.set(focus[0] - distance * 0.34, distance * 0.78, focus[1] + distance * 0.62);
      controls.current?.target.set(focus[0], 0, focus[1]);
    }
    controls.current?.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (previousFocus.current[0] !== focus[0] || previousFocus.current[1] !== focus[1]) {
      previousFocus.current = [focus[0], focus[1]];
      moveToOverview();
    }
  }, [focus[0], focus[1], moveToOverview]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      // Let sheets, menus and the parent view consume Escape before resetting the map.
      queueMicrotask(() => {
        if (event.defaultPrevented || !controls.current) return;
        moveToOverview();
      });
    };
    window.addEventListener('keydown', onKey);
    gl.domElement.addEventListener('pointerdown', stopTransition);
    gl.domElement.addEventListener('wheel', stopTransition, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      gl.domElement.removeEventListener('pointerdown', stopTransition);
      gl.domElement.removeEventListener('wheel', stopTransition);
      stopTransition();
    };
  }, [controls, moveToOverview, stopTransition, gl]);
  return null;
}

/** Ticks at 30fps only while something on the map animates (walkers, live-offer ripples). Gestures invalidate on their own. */
function MapAnimationClock({ running }: { running: boolean }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!running) return;
    invalidate();
    const timer = window.setInterval(() => invalidate(), 1000 / 30);
    return () => window.clearInterval(timer);
  }, [running, invalidate]);
  return null;
}

/** Arrow-key panning is enabled when the map canvas has focus. */
function KeyboardPan({ controls }: { controls: React.RefObject<MapControlsImpl | null> }) {
  const { camera, gl, invalidate } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Neighborhood map. Use arrow keys to pan.');
    const focusMap = () => canvas.focus({ preventScroll: true });
    const pan = (event: KeyboardEvent) => {
      if (document.activeElement !== canvas || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const control = controls.current;
      if (!control) return;
      event.preventDefault();
      const forward = camera.getWorldDirection(new Vector3());
      forward.y = 0;
      if (forward.lengthSq() < 1e-6) return;
      forward.normalize();
      const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
      const direction = event.key === 'ArrowLeft' ? right
        : event.key === 'ArrowRight' ? right.clone().negate()
          : event.key === 'ArrowUp' ? forward : forward.clone().negate();
      const distance = Math.min(240, Math.max(35, camera.position.distanceTo(control.target) * 0.075));
      direction.multiplyScalar(distance);
      camera.position.add(direction);
      control.target.add(direction);
      control.update();
      invalidate();
    };
    canvas.addEventListener('pointerdown', focusMap);
    canvas.addEventListener('keydown', pan);
    return () => {
      canvas.removeEventListener('pointerdown', focusMap);
      canvas.removeEventListener('keydown', pan);
    };
  }, [camera, controls, gl, invalidate]);
  return null;
}

export function CityMap({
  ringCenter, radius, onRadiusChange, onRadiusCommit, radiusLabel, traffic, people, shopLabel, live, you, markers, onSelect, route, routeLegs, walkTimes, deadSpots, customers, customerLabels, customerOutside, maxZoomOut = 3400, overviewRadius, viewKey, className, children, paused = false,
}: Props) {
  const controls = useRef<MapControlsImpl | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const handleAngle = useRef(Math.PI / 4);
  const shopLabelRef = useRef<HTMLDivElement | null>(null);
  const customerLayer = useRef<HTMLDivElement | null>(null);
  const markerLayer = useRef<HTMLDivElement | null>(null);
  const reduceMotion = useReducedMotion();
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const level = traffic ? intensity(traffic.day, traffic.hour) : people ? intensity(people.day, people.hour) : 0.5;
  useEffect(() => {
    uniformsShared.uCenter.value = ringCenter;
    uniformsShared.uRadius.value = radius;
  }, [ringCenter, radius]);

  return (
    <div className={`overflow-hidden bg-[linear-gradient(180deg,#f6f6f6_0%,#e2e2e2_46%,#d6d6d6_100%)] ${className ?? 'relative'}`}>
      <Canvas
        frameloop={hidden ? 'never' : 'demand'}
        dpr={[1, 1.25]} gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false }} performance={{ min: 0.6 }}
        camera={{ fov: 36, near: 5, far: cityCameraFar(maxZoomOut), position: [0, 1500, 1500] }}
        onCreated={({ gl }) => gl.setClearColor(new Color('#000000'), 0)}
        aria-label="Neighborhood map"
      >
        <MapAnimationClock running={!hidden && !paused && !reduceMotion && (Boolean(people) || Boolean(live))} />
        <Suspense fallback={null}>
          <Rig focus={you ?? ringCenter} radius={radius} overviewRadius={overviewRadius} controls={controls} maxDistance={maxZoomOut} viewKey={viewKey} />
          <CityOverview />
          <Buildings />
          <Streets level={level} heat={Boolean(traffic)} walkTimes={walkTimes} deadSpots={deadSpots} />
          {customers && customers.length > 0 && <Customers points={customers} outside={customerOutside} />}
          {people && <People level={level} center={ringCenter} radius={radius} onCount={people.onCount} />}
          <RadiusRing
            center={ringCenter} radius={radius} label={radiusLabel} editable={Boolean(onRadiusChange)}
            onChange={onRadiusChange} onCommit={onRadiusCommit} live={live} controls={controls}
           angle={handleAngle} />
          {customers && customerLabels && <CustomerLabelTracker points={customers} layer={customerLayer} />}
          {radiusLabel && <RadiusLabelTracker center={ringCenter} radius={radius} target={labelRef} angle={handleAngle} />}
          {shopLabel && <group position={[ringCenter[0], 0, ringCenter[1]]}><Shop label={shopLabel} /></group>}
          {shopLabel && <PointLabelTracker point={[ringCenter[0], 46, ringCenter[1]]} target={shopLabelRef} />}
          {you && <You position={you} />}
          {route && route.length > 1 && <Route key={route.map((p) => p.join()).join('|').length + ':' + route[route.length - 1].join() + ':' + (routeLegs?.length ?? 0)} points={route} legs={routeLegs} />}
          {markers && <Markers markers={markers} onSelect={onSelect} layer={markerLayer} />}
          <MapControls
            ref={controls} makeDefault enableDamping dampingFactor={0.08} maxPolarAngle={1.18} minDistance={200} maxDistance={maxZoomOut}
            screenSpacePanning={false}
          />
          <KeyboardPan controls={controls} />
        </Suspense>
      </Canvas>
      <div ref={markerLayer} className="pointer-events-none absolute inset-0 overflow-hidden" />
      {customers && customerLabels && (
        <div ref={customerLayer} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          {customers.map((_, i) => (
            <span key={i} className={customerLabels[i] ? "absolute top-0 left-0 rounded-[4px] bg-ink px-1 py-0.5 text-[10.5px] leading-none font-semibold whitespace-nowrap text-paper tnum" : "hidden"}>{customerLabels[i]}</span>
          ))}
        </div>
      )}
      {shopLabel && (
        <div ref={shopLabelRef} className="pointer-events-none absolute top-0 left-0 z-20 flex items-center gap-1.5 rounded-md bg-ink px-2.5 py-1.5 text-[12.5px] font-semibold whitespace-nowrap text-paper shadow-lift" aria-hidden>
          <span className="size-1.5 rounded-full bg-paper" />{shopLabel}
        </div>
      )}
      {radiusLabel && (
        <div ref={labelRef} className="pointer-events-none absolute top-0 left-0 z-10 rounded-[4px] bg-ink px-2 py-1 text-[12px] font-semibold whitespace-nowrap text-paper tnum" aria-hidden>{radiusLabel}</div>
      )}
      {children}
    </div>
  );
}

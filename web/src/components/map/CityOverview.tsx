import { useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, DoubleSide } from 'three';
import earcut from 'earcut';
import { toScene } from '@/lib/geo';
import { loadCityOverview, type CityOverviewData } from '@/lib/city-overview';

function landGeometry(polygons: CityOverviewData['shoreline']) {
  const positions: number[] = [], indices: number[] = [];
  for (const polygon of polygons) {
    const flat: number[] = [], holes: number[] = [];
    const base = positions.length / 3;
    polygon.forEach((ring, index) => {
      if (index) holes.push(flat.length / 2);
      for (const [lng, lat] of ring) {
        const [x, z] = toScene(lat, lng);
        flat.push(x, z); positions.push(x, -1, z);
      }
    });
    indices.push(...earcut(flat, holes, 2).map((index) => base + index));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(positions), 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function OverviewRoads({ data }: { data: CityOverviewData }) {
  const roads = useMemo(() => {
    const roads = new BufferGeometry();
    const points = new Float32Array(data.roads.length / 2 * 3);
    for (let i = 0; i < data.roads.length; i += 2) {
      points[i / 2 * 3] = data.roads[i]; points[i / 2 * 3 + 1] = 0.2; points[i / 2 * 3 + 2] = data.roads[i + 1];
    }
    roads.setAttribute('position', new BufferAttribute(points, 3));
    roads.computeBoundingSphere();
    return roads;
  }, [data]);
  useEffect(() => () => roads.dispose(), [roads]);
  return <lineSegments geometry={roads} renderOrder={1}><lineBasicMaterial color="#bfc4c7" transparent opacity={0.68} depthWrite={false} /></lineSegments>;
}

/** Coastlines render immediately; the borough overview loads outside the main app bundle. */
export function CityOverview() {
  const [data, setData] = useState<CityOverviewData | null>(null);
  const invalidate = useThree((state) => state.invalidate);
  const land = useMemo(() => data ? landGeometry(data.shoreline) : null, [data]);
  useEffect(() => {
    let mounted = true;
    void loadCityOverview().then((data) => { if (mounted) { setData(data); invalidate(); } })
      .catch(() => console.warn('The wider city overview could not be loaded.'));
    return () => { mounted = false; };
  }, [invalidate]);
  useEffect(() => () => { land?.dispose(); }, [land]);
  return <>
    <mesh rotation-x={-Math.PI / 2} position-y={-3} renderOrder={-10}><planeGeometry args={[200000, 200000]} /><meshBasicMaterial color="#dce4e8" depthTest={false} depthWrite={false} /></mesh>
    {land && <mesh geometry={land}><meshBasicMaterial color="#f0f0ed" side={DoubleSide} /></mesh>}
    {data && <OverviewRoads data={data} />}
  </>;
}

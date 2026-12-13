import { useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, MeshLambertMaterial } from 'three';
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

function OverviewBlocks({ data }: { data: CityOverviewData }) {
  const { blocks, roads } = useMemo(() => {
    const material = new MeshLambertMaterial({ color: '#bcc0c2' });
    const blocks = new InstancedMesh(new BoxGeometry(1, 1, 1), material, data.blocks.length / 4);
    const matrix = new Matrix4();
    for (let i = 0; i < data.blocks.length; i += 4) {
      const x = data.blocks[i], z = data.blocks[i + 1], height = data.blocks[i + 2], width = data.blocks[i + 3];
      const h = height * 0.45;
      matrix.makeScale(width, h, width).setPosition(x, h / 2, z);
      blocks.setMatrixAt(i / 4, matrix);
    }
    blocks.instanceMatrix.needsUpdate = true;
    blocks.computeBoundingSphere();
    const roads = new BufferGeometry();
    const points = new Float32Array(data.roads.length / 2 * 3);
    for (let i = 0; i < data.roads.length; i += 2) {
      points[i / 2 * 3] = data.roads[i]; points[i / 2 * 3 + 1] = 0.2; points[i / 2 * 3 + 2] = data.roads[i + 1];
    }
    roads.setAttribute('position', new BufferAttribute(points, 3));
    roads.computeBoundingSphere();
    return { blocks, roads };
  }, [data]);
  useEffect(() => () => { blocks.geometry.dispose(); (blocks.material as MeshLambertMaterial).dispose(); roads.dispose(); }, [blocks, roads]);
  return <>
    <primitive object={blocks} />
    <lineSegments geometry={roads} renderOrder={1}><lineBasicMaterial color="#ffffff" transparent opacity={0.55} depthWrite={false} /></lineSegments>
  </>;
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
    <ambientLight intensity={1.1} />
    <directionalLight position={[-6000, 12000, 4000]} intensity={0.65} />
    <mesh rotation-x={-Math.PI / 2} position-y={-3} renderOrder={-10}><planeGeometry args={[200000, 200000]} /><meshBasicMaterial color="#dce1e4" depthTest={false} depthWrite={false} /></mesh>
    {land && <mesh geometry={land}><meshBasicMaterial color="#eeeeeb" side={DoubleSide} /></mesh>}
    {data && <OverviewBlocks data={data} />}
  </>;
}

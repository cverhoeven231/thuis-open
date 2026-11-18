import { Line } from '@react-three/drei';
import { findRoom } from '@thuis/shared';
import { useMemo } from 'react';
import { useUi } from '../../../state/ui';
import type { ScenePalette } from '../sceneColors';
import { useSceneInfo } from './sceneInfo';

/** Crisp outline around the selected room's floor; reads better than a heavy tint. */
export function SelectionOutline({ palette }: { palette: ScenePalette }) {
  const selected = useUi((s) => s.selectedRoom);
  const { plan } = useSceneInfo();
  const points = useMemo(() => {
    const room = findRoom(plan, selected);
    const floor = plan.floors.find((f) => f.id === room?.floorId);
    if (!room || !floor || room.polygon.length < 3) return null;
    const pts = room.polygon.map(([x, y]) => [x, floor.elevation + 0.035, -y] as [number, number, number]);
    return [...pts, pts[0]!];
  }, [selected, plan]);
  if (!points) return null;
  return <Line points={points} color={palette.outline} lineWidth={2.5} transparent opacity={0.9} raycast={() => null} />;
}

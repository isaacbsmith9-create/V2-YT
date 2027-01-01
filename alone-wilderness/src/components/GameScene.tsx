import { Canvas } from '@react-three/fiber';
import { useGame } from '../game/store';
import { Rig } from './Rig';
import { Atmosphere } from './Atmosphere';
import { Terrain, Water } from './Terrain';
import { Vegetation } from './Vegetation';
import { Structures, BuildGhost } from './Props';
import { Creatures } from './Creatures';
import { placeStructure, cancelBuild, treeChop, meleeAttack, startDraw, throwSpear } from '../game/actions';
import { sim } from '../game/sim';

export function GameScene() {
  const quality = useGame((s) => s.settings.quality);
  const fov = useGame((s) => s.settings.fov);

  const onMouseDown = (e: React.MouseEvent) => {
    const s = useGame.getState();
    if (s.screen !== 'playing' || s.sleeping) return;
    if (e.button === 2) { if (s.buildPlan) cancelBuild(); else if (document.pointerLockElement) throwSpear(); return; }
    if (e.button !== 0) return;
    if (!document.pointerLockElement) {
      (e.currentTarget.querySelector('canvas') as HTMLCanvasElement | null)?.requestPointerLock?.();
      if (!s.buildPlan) return;
    }
    if (s.buildPlan) { placeStructure(); return; }
    const t = sim.target;
    if (s.held === 'bow') { startDraw(); return; }
    if (t?.kind === 'tree' && t.tree) { treeChop(t.tree); return; }
    meleeAttack();
  };

  return (
    <div className="scene" onMouseDown={onMouseDown} onContextMenu={(e) => e.preventDefault()}>
      <Canvas
        shadows={quality > 0}
        dpr={1}
        camera={{ fov, near: 0.08, far: 900, position: [0, 2, 0] }}
        gl={{ antialias: quality > 0, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#9fb2b8']} />
        <Rig />
        <Atmosphere />
        <Terrain />
        <Water />
        <Vegetation />
        <Structures />
        <Creatures />
        <BuildGhost />
      </Canvas>
    </div>
  );
}

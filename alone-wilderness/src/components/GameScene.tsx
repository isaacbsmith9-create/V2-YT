import { Canvas } from '@react-three/fiber';
import { useGame } from '../game/store';
import { Rig } from './Rig';
import { Atmosphere } from './Atmosphere';
import { Terrain } from './Terrain';
import { Water } from './Water';
import { Post } from './Post';
import { Weather } from './Weather';
import { Vegetation } from './Vegetation';
import { Structures, BuildGhost } from './Props';
import { Creatures } from './Creatures';
import { placeStructure, cancelBuild, treeChop, meleeAttack, startDraw, throwSpear } from '../game/actions';
import { sim } from '../game/sim';
import { canLook, look } from '../game/player';
import { lockPointer } from '../game/pointer';

export function GameScene() {
  const fov = useGame((s) => s.settings.fov);

  const onMouseDown = (e: React.MouseEvent) => {
    const s = useGame.getState();
    if (s.screen !== 'playing' || s.sleeping) return;
    if (e.button === 2) { if (s.buildPlan) cancelBuild(); else if (canLook()) throwSpear(); return; }
    if (e.button !== 0) return;
    if (!document.pointerLockElement) {
      lockPointer();
      if (!s.buildPlan && !look.free) return;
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
        shadows="percentage"
        flat
        camera={{ fov, near: 0.1, far: 9500, position: [0, 2, 0] }}
        gl={{ antialias: false, stencil: false, powerPreference: 'high-performance' }}
      >
        <Rig />
        <Atmosphere />
        <Terrain />
        <Water />
        <Vegetation />
        <Structures />
        <Creatures />
        <BuildGhost />
        <Weather />
        <Post />
      </Canvas>
    </div>
  );
}

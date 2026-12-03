import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGameStore } from '../../hooks/useGameStore.js';
import { createAntipodalGhost, ghostTwinOn } from './antipodalGhost.js';

// The played worm's mirror image at the antipode (antipodalGhost.js). Mount it
// after the worm's body and face so its frame callback reads this frame's
// instance counts; the twin camera draws after every priority-0 callback.
// Hidden in the demo. It rides tunnels with the worm (towards it, on a solved
// cube: the shader keeps it off the ride's lens) and fades with the worm when
// the worm falls.
export function AntipodalGhost({ worm, source }) {
  const ghost = useMemo(() => createAntipodalGhost(), []);
  useEffect(() => () => ghost.dispose(), [ghost]);
  useFrame(() => {
    const state = useGameStore.getState();
    const show = ghostTwinOn(state.settings) && !state.demoMode;
    const opacity = 1 - (worm.cautionFall?.current?.dissolve ?? 0);
    ghost.sync(source.current ?? null, { show, opacity });
  });
  return <primitive object={ghost.root} dispose={null} />;
}

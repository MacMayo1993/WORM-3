import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { selectCubeInputBlocked } from '../hooks/uiSurfaces.js';
import { useGameStore } from '../hooks/useGameStore.js';
import { buildManifoldGridMap } from '../game/manifoldLogic.js';
import { isHealable } from '../game/chaosHeal.js';
import { getManifoldGridId } from '../game/gridIds.js';
import { healPlan } from '../game/cascadeTargets.js';
import { stormMeshIndex } from '../game/chaosStormEvents.js';
import { SURFACE_OFFSET } from '../utils/constants.js';
import { feel } from '../utils/feel.js';
import { createHealController } from './healController.js';

const normals = { PX: [1,0,0], NX: [-1,0,0], PY: [0,1,0], NY: [0,-1,0], PZ: [0,0,1], NZ: [0,0,-1] };
const zAxis = new THREE.Vector3(0,0,1);
const ignoreRay = () => null;

export default function ChaosHealScene({ input, pieces }) {
  const { camera, gl } = useThree();
  const marker = useRef(null);
  const dots = useRef(null);
  const ui = useRef({ keyTarget: null, pointer: null, board: null, map: null, skipFrame: false });
  const view = useMemo(() => {
    const p = new THREE.Vector3(), n = new THREE.Vector3(), eye = new THREE.Vector3();
    let rect;
    const refreshBounds = () => { rect = gl.domElement.getBoundingClientRect(); };
    function locate(tile) {
      const mesh = pieces.current?.[stormMeshIndex(tile, useGameStore.getState().size)];
      if (!mesh) return false;
      mesh.updateWorldMatrix(true, false);
      n.fromArray(normals[tile.dirKey]).transformDirection(mesh.matrixWorld);
      p.setFromMatrixPosition(mesh.matrixWorld).addScaledVector(n, SURFACE_OFFSET + 0.065);
      return true;
    }
    function project(tile) {
      if (!locate(tile) || n.dot(eye.copy(camera.position).sub(p)) <= 0) return null;
      p.project(camera);
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1) return null;
      if (!rect) refreshBounds();
      return { x: rect.left + (1+p.x)*rect.width/2, y: rect.top + (1-p.y)*rect.height/2 };
    }
    return { p, n, locate, project, refreshBounds };
  }, [camera, gl, pieces]);
  const controller = useMemo(() => createHealController(useGameStore, view.project, name => feel(name, { priority: 1 })), [view]);
  useLayoutEffect(() => {
    input.current = controller;
    return () => { input.current = null; };
  }, [input, controller]);

  const targets = () => {
    const s = useGameStore.getState(), u = ui.current;
    if (s.cubies !== u.board) {
      u.board = s.cubies;
      u.map = buildManifoldGridMap(s.cubies, s.size);
    }
    return u.map;
  };
  useEffect(() => {
    const u = ui.current;
    const key = event => {
      const s = useGameStore.getState();
      if (!s.cascadeRun || !s.chaosLevel || s.disparityWinner || selectCubeInputBlocked(s) || event.repeat || event.altKey || event.metaKey || event.ctrlKey ||
          event.target?.closest?.('input,select,textarea,[contenteditable="true"],[role="dialog"]')) return;
      if (event.key.toLowerCase() === 'j') {
        view.refreshBounds();
        const visible = [...targets()].filter(([, t]) => isHealable(t.sticker, s.disparityFlipCap) && view.project(t));
        const index = visible.findIndex(([id]) => id === u.keyTarget);
        u.keyTarget = visible[(index+1) % visible.length]?.[0] ?? null;
        gl.domElement.tabIndex = -1; gl.domElement.focus({ preventScroll: true });
        event.preventDefault();
      } else if (event.key === 'Enter' && u.keyTarget && !event.target?.closest?.('button')) {
        controller.tap(targets().get(u.keyTarget)); event.preventDefault();
      }
    };
    const pointer = event => {
      u.keyTarget = null;
      u.pointer = event.pointerType === 'mouse' && event.target === gl.domElement ? { x: event.clientX, y: event.clientY } : null;
    };
    const visibility = () => { u.skipFrame = true; };
    window.addEventListener('keydown', key);
    window.addEventListener('pointermove', pointer);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('keydown', key); window.removeEventListener('pointermove', pointer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [controller, gl, view]);

  useFrame((_, dt) => {
    const u = ui.current;
    if (document.hidden || u.skipFrame) { u.skipFrame = false; return; }
    controller.advance(dt * 1000);
    const s = useGameStore.getState(), run = s.cascadeRun;
    const ring = marker.current, path = dots.current;
    if (!ring || !path) return;
    ring.visible = path.visible = false;
    if (!run || s.disparityWinner || s.animState || (!run.bridge && run.score && !u.keyTarget)) return;
    view.refreshBounds();
    const map = targets();
    let selected = map.get(u.keyTarget);
    if (!selected || !isHealable(selected.sticker, s.disparityFlipCap)) {
      let distance = Infinity;
      selected = null;
      for (const t of map.values()) {
        if (!isHealable(t.sticker, s.disparityFlipCap)) continue;
        const xy = view.project(t);
        if (!xy) continue;
        if (!u.pointer) { selected = t; break; }
        const d = Math.hypot(xy.x-u.pointer.x, xy.y-u.pointer.y);
        if (d < distance) { distance = d; selected = t; }
      }
    }
    if (!selected || !view.locate(selected)) return;
    if (u.keyTarget) u.keyTarget = getManifoldGridId(selected.sticker, s.size);
    ring.visible = true;
    ring.position.copy(view.p); ring.quaternion.setFromUnitVectors(zAxis, view.n);
    if (!run.bridge) return;
    if (u.previewBoard !== s.cubies || u.previewTile !== selected) {
      u.previewBoard = s.cubies; u.previewTile = selected;
      u.bridge = healPlan(s.cubies, s.size, selected, s.disparityFlipCap, true).bridge;
    }
    if (!u.bridge) return;
    const points = [u.bridge.from, u.bridge.gap, u.bridge.entry].map(id => {
      view.locate(map.get(id)); return view.p.clone();
    });
    path.visible = true;
    path.children.forEach((dot, i) => {
      const t = i / (path.children.length - 1) * 2;
      const leg = Math.min(1, Math.floor(t));
      dot.position.lerpVectors(points[leg], points[leg+1], t-leg);
    });
  });
  return <>
    <mesh ref={marker} visible={false} raycast={ignoreRay}><ringGeometry args={[0.31,0.36,32]} /><meshBasicMaterial color="#fff9a5" toneMapped={false} side={THREE.DoubleSide} /></mesh>
    <group ref={dots} visible={false}>{Array.from({ length: 9 }, (_, i) =>
      <mesh key={i} raycast={ignoreRay}><sphereGeometry args={[0.048,6,4]} /><meshBasicMaterial color="#ffe343" toneMapped={false} /></mesh>)}</group>
  </>;
}

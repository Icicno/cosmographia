'use client';

import { useEffect, useRef, type ComponentRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import gsap from 'gsap';
import { getCelestialById } from '@/data/celestialCatalog';
import { equatorialToCartesian } from '@/lib/astro';
import { getBodyPosition } from '@/lib/orbits';
import { auToSceneDistance, clamp } from '@/lib/scale';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialNode, ViewMode } from '@/types/cosmic';

export interface CameraRigProps {
  /** Whether OrbitControls may be enabled outside automated transitions. Defaults to `true`. */
  enabled?: boolean;
}

type OrbitControlsHandle = ComponentRef<typeof OrbitControls>;

type RigMode =
  | 'earth_spawn'
  | 'ascending'
  | 'skip_settling'
  | 'free'
  | 'flying_to_body'
  | 'locked_on_body'
  | 'releasing_lock';

interface TweenProgress {
  progress: number;
}

interface ScratchPool {
  earthPos: THREE.Vector3;
  bodyPos: THREE.Vector3;
  prevBodyPos: THREE.Vector3;
  dirFromSun: THREE.Vector3;
  dirToSun: THREE.Vector3;
  tangent: THREE.Vector3;
  viewDir: THREE.Vector3;
  viewForward: THREE.Vector3;
  cameraRight: THREE.Vector3;
  destCam: THREE.Vector3;
  destTarget: THREE.Vector3;
  startCam: THREE.Vector3;
  startTarget: THREE.Vector3;
  bezierP0: THREE.Vector3;
  bezierP1: THREE.Vector3;
  bezierP2: THREE.Vector3;
  bezierP3: THREE.Vector3;
  delta: THREE.Vector3;
  tempA: THREE.Vector3;
  tempB: THREE.Vector3;
  flyApproachDir: THREE.Vector3;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const DEFAULT_FOV = 45;
const DEEP_SPACE_FOV = 82;
const DEEP_SPACE_FOCUS_FOV = 34;
const DEEP_SPACE_FOCUS_RADIUS = 10;
const ASCEND_PEAK_FOV = 58;

const MARS_ORBIT_RADIUS = auToSceneDistance(1.524);
const JUPITER_ORBIT_RADIUS = auToSceneDistance(5.203);

export const SOLAR_OVERVIEW_CAMERA_POSITION: readonly [number, number, number] = [
  18,
  Number((MARS_ORBIT_RADIUS * 1.85).toFixed(2)),
  Number((JUPITER_ORBIT_RADIUS * 1.92).toFixed(2)),
];

export const SOLAR_OVERVIEW_TARGET: readonly [number, number, number] = [0, 0, 0];

const MILKY_WAY_OVERVIEW_POSITION: readonly [number, number, number] = [0, 50, 86];
const MILKY_WAY_OVERVIEW_TARGET: readonly [number, number, number] = [0, 0, 0];

// Orient initial Deep Space camera inside the 3D parallax star shell looking straight at the Galactic Core
const _gcDir = equatorialToCartesian(17.7611, -29.0078, 1);
const DEEP_SPACE_OVERVIEW_POSITION: readonly [number, number, number] = [
  -_gcDir[0] * 18,
  -_gcDir[1] * 18,
  -_gcDir[2] * 18,
];
const DEEP_SPACE_OVERVIEW_TARGET: readonly [number, number, number] = [0, 0, 0];

/**
 * Compute horizontal off-axis frustum shift fraction `[0, 0.36]` so a focused celestial
 * body stays dead-center inside the unobstructed left viewport while `OrbitControls.target`
 * remains locked on the body's true 3D center (zero orbit drift when dragging).
 */
function computeDesiredDrawerShiftFrac(
  viewportWidth: number,
  drawerOpen: boolean,
  drawerTempHidden: boolean,
  drawerExpanded: boolean
): number {
  if (!drawerOpen || drawerTempHidden || viewportWidth < 768) {
    return 0;
  }
  const marginPx = 16;
  const drawerPx = drawerExpanded
    ? Math.min(920, viewportWidth * 0.62)
    : Math.min(460, Math.max(340, viewportWidth * 0.3));
  const occupiedFraction = clamp((drawerPx + marginPx) / Math.max(1, viewportWidth), 0, 0.68);
  return occupiedFraction * 0.5;
}

function applyCameraHorizontalOffset(
  camera: THREE.Camera,
  width: number,
  height: number,
  shiftFrac: number
): void {
  if (!isPerspectiveCamera(camera) || width <= 0 || height <= 0) return;
  const offsetPx = shiftFrac * width;
  if (Math.abs(offsetPx) < 0.25) {
    if (camera.view && camera.view.enabled) {
      camera.clearViewOffset();
    }
    return;
  }
  camera.setViewOffset(width, height, offsetPx, 0, width, height);
}

function createScratchPool(): ScratchPool {
  return {
    earthPos: new THREE.Vector3(),
    bodyPos: new THREE.Vector3(),
    prevBodyPos: new THREE.Vector3(),
    dirFromSun: new THREE.Vector3(),
    dirToSun: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    viewDir: new THREE.Vector3(),
    viewForward: new THREE.Vector3(),
    cameraRight: new THREE.Vector3(),
    destCam: new THREE.Vector3(),
    destTarget: new THREE.Vector3(),
    startCam: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    bezierP0: new THREE.Vector3(),
    bezierP1: new THREE.Vector3(),
    bezierP2: new THREE.Vector3(),
    bezierP3: new THREE.Vector3(),
    delta: new THREE.Vector3(),
    tempA: new THREE.Vector3(),
    tempB: new THREE.Vector3(),
    flyApproachDir: new THREE.Vector3(0.45, 0.32, 0.84).normalize(),
  };
}

function ensureScratch(ref: { current: ScratchPool | null }): ScratchPool {
  if (ref.current === null) {
    ref.current = createScratchPool();
  }
  return ref.current;
}

function isPerspectiveCamera(cam: THREE.Camera): cam is THREE.PerspectiveCamera {
  return cam instanceof THREE.PerspectiveCamera;
}

function isReducedMotionActive(storeReducedMotion: boolean): boolean {
  if (storeReducedMotion) return true;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getOverviewPose(
  viewMode: ViewMode,
  outCam: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  if (viewMode === 'milky_way') {
    outCam.set(
      MILKY_WAY_OVERVIEW_POSITION[0],
      MILKY_WAY_OVERVIEW_POSITION[1],
      MILKY_WAY_OVERVIEW_POSITION[2]
    );
    outTarget.set(
      MILKY_WAY_OVERVIEW_TARGET[0],
      MILKY_WAY_OVERVIEW_TARGET[1],
      MILKY_WAY_OVERVIEW_TARGET[2]
    );
    return;
  }

  if (viewMode === 'deep_space') {
    outCam.set(
      DEEP_SPACE_OVERVIEW_POSITION[0],
      DEEP_SPACE_OVERVIEW_POSITION[1],
      DEEP_SPACE_OVERVIEW_POSITION[2]
    );
    outTarget.set(
      DEEP_SPACE_OVERVIEW_TARGET[0],
      DEEP_SPACE_OVERVIEW_TARGET[1],
      DEEP_SPACE_OVERVIEW_TARGET[2]
    );
    return;
  }

  outCam.set(
    SOLAR_OVERVIEW_CAMERA_POSITION[0],
    SOLAR_OVERVIEW_CAMERA_POSITION[1],
    SOLAR_OVERVIEW_CAMERA_POSITION[2]
  );
  outTarget.set(
    SOLAR_OVERVIEW_TARGET[0],
    SOLAR_OVERVIEW_TARGET[1],
    SOLAR_OVERVIEW_TARGET[2]
  );
}

/**
 * Compute Earth's stratospheric hero-framed spawn vantage point from live `orbits.ts`
 * coordinates so Earth sits majestically in the lower-middle foreground lit by the Sun.
 */
function computeEarthSpawnPose(
  simTimeDays: number,
  scratch: ScratchPool,
  outCam: THREE.Vector3,
  outTarget: THREE.Vector3,
  ambientPhase = 0,
  enableDrift = false
): void {
  const earthTuple = getBodyPosition('earth', simTimeDays);
  scratch.earthPos.set(earthTuple[0], earthTuple[1], earthTuple[2]);

  const radialLenSq = scratch.earthPos.lengthSq();
  if (radialLenSq > 1e-6) {
    scratch.dirFromSun.copy(scratch.earthPos).normalize();
  } else {
    scratch.dirFromSun.set(1, 0, 0);
  }
  scratch.dirToSun.copy(scratch.dirFromSun).negate();
  scratch.tangent.crossVectors(WORLD_UP, scratch.dirFromSun);
  if (scratch.tangent.lengthSq() < 1e-6) {
    scratch.tangent.set(0, 0, 1);
  } else {
    scratch.tangent.normalize();
  }

  const earthRadius = getCelestialById('earth')?.renderRadius ?? 0.128;
  const driftLateral = enableDrift ? Math.sin(ambientPhase * 0.28) * 0.09 * earthRadius : 0;
  const driftVertical = enableDrift ? Math.cos(ambientPhase * 0.21) * 0.045 * earthRadius : 0;

  // Position camera on Earth's sunlit crescent/terminator side above the upper atmosphere
  // scaled proportionally to Earth's true 1:1 renderRadius
  outCam
    .copy(scratch.earthPos)
    .addScaledVector(scratch.dirToSun, 1.48 * earthRadius)
    .addScaledVector(scratch.tangent, 1.62 * earthRadius + driftLateral)
    .addScaledVector(WORLD_UP, 0.72 * earthRadius + driftVertical);

  // Aim slightly above Earth's center so the glowing horizon curves cleanly below the centered title
  outTarget
    .copy(scratch.earthPos)
    .addScaledVector(WORLD_UP, 0.34 * earthRadius)
    .addScaledVector(scratch.tangent, -0.14 * earthRadius);
}

/**
 * Compute optimal framing distance for a selected celestial body, scaled proportionally
 * to each body's true 1:1 `renderRadius` so both gas giants and tiny rocky planets
 * fill the left 1/3 reading viewport identically.
 */
function getFocusDistance(body: CelestialNode): number {
  const radius = Math.max(0.012, body.renderRadius);

  if (body.id === 'sun') {
    return radius * 3.8;
  }
  if (body.id === 'saturn') {
    // Extra clearance for Saturn's wide ring plane
    return radius * 5.6;
  }
  if (body.id === 'm87_blackhole') {
    return 16.5;
  }
  if (body.id === 'crab_pulsar') {
    return 12.2;
  }
  if (body.viewMode === 'milky_way') {
    return Math.max(radius * 4.6, 9.5);
  }
  if (body.category === 'station') {
    return radius * 3.8;
  }
  if (body.category === 'comet') {
    return radius * 6.5;
  }
  return radius * 4.2;
}

/**
 * Compute a flattering viewing direction from the body toward the camera.
 * For solar bodies, views the sunlit 3/4 crescent/gibbous hemisphere; for the Sun
 * or galactic objects, preserves the camera's current approach azimuth.
 */
function computeBodyApproachDirection(
  body: CelestialNode,
  bodyPos: THREE.Vector3,
  currentCamPos: THREE.Vector3,
  scratch: ScratchPool,
  outDir: THREE.Vector3
): void {
  if (body.viewMode === 'solar' && body.id !== 'sun' && bodyPos.lengthSq() > 1e-4) {
    scratch.dirFromSun.copy(bodyPos).normalize();
    scratch.dirToSun.copy(scratch.dirFromSun).negate();
    scratch.tangent.crossVectors(WORLD_UP, scratch.dirFromSun);
    if (scratch.tangent.lengthSq() < 1e-6) {
      scratch.tangent.set(0, 0, 1);
    } else {
      scratch.tangent.normalize();
    }

    outDir
      .set(0, 0, 0)
      .addScaledVector(scratch.dirToSun, 0.62)
      .addScaledVector(scratch.tangent, 0.72)
      .addScaledVector(WORLD_UP, 0.32)
      .normalize();
    return;
  }

  outDir.subVectors(currentCamPos, bodyPos);
  outDir.y = 0;
  if (outDir.lengthSq() < 1e-4) {
    outDir.set(0.45, 0, 0.84);
  }
  outDir.normalize();
  outDir.y = 0.36;
  outDir.normalize();
}

/**
 * Compute camera position and look-at target for focusing `body`.
 * `outTarget` ALWAYS locks strictly onto the body's true 3D center (`outBodyPos`);
 * horizontal framing clearance for the right drawer is applied via `camera.setViewOffset`
 * so orbiting 360° rotates cleanly around the planet without ever drifting behind the drawer.
 */
function computeBodyFocusPose(
  body: CelestialNode,
  simTimeDays: number,
  viewMode: ViewMode,
  approachDir: THREE.Vector3,
  scratch: ScratchPool,
  outBodyPos: THREE.Vector3,
  outCam: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  // In Deep Space Sphere mode, nodes live on the J2000 celestial sphere at (raHours, decDeg).
  // Aim outward from the sky-sphere center (0, 0, 0) straight at the object's equatorial direction.
  if (viewMode === 'deep_space' && body.equatorial) {
    const [dx, dy, dz] = equatorialToCartesian(
      body.equatorial.raHours,
      body.equatorial.decDeg,
      1
    );
    outBodyPos.set(0, 0, 0);
    outTarget.set(0, 0, 0);
    outCam.set(
      -dx * DEEP_SPACE_FOCUS_RADIUS,
      -dy * DEEP_SPACE_FOCUS_RADIUS,
      -dz * DEEP_SPACE_FOCUS_RADIUS
    );
    return;
  }

  const tuple = getBodyPosition(body.id, simTimeDays);
  outBodyPos.set(tuple[0], tuple[1], tuple[2]);

  const distance = getFocusDistance(body);
  scratch.viewDir.copy(approachDir).normalize();

  outTarget.copy(outBodyPos);
  outCam.copy(outBodyPos).addScaledVector(scratch.viewDir, distance);
}

/**
 * Evaluate cubic Bezier curve `B(u)` into `out` with zero allocations.
 */
function evaluateCubicBezier(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  u: number,
  out: THREE.Vector3
): void {
  const t = clamp(u, 0, 1);
  const inv = 1 - t;
  const b0 = inv * inv * inv;
  const b1 = 3 * inv * inv * t;
  const b2 = 3 * inv * t * t;
  const b3 = t * t * t;

  out.set(
    b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
    b0 * p0.z + b1 * p1.z + b2 * p2.z + b3 * p3.z
  );
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function syncOrbitControlsImmediate(controls: OrbitControlsHandle | null): void {
  if (!controls) return;
  const prevDamping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = prevDamping;
}

function setCameraFov(camera: THREE.Camera, fov: number): void {
  if (!isPerspectiveCamera(camera)) return;
  if (Math.abs(camera.fov - fov) > 1e-3) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/**
 * Unified 3D Camera Choreography & OrbitControls Rig for Cosmographia.
 *
 * Mounted inside `<Canvas>` by `SceneCanvas`. Driven by `useCosmicStore`:
 * 1. Launches positioned at Earth's stratospheric hero vantage point.
 * 2. Executes a 4.5s GSAP cubic Bezier ascend curve (0.5s gentle transition under
 *    `prefers-reduced-motion`), supporting immediate smooth skip on `Enter`/`Space`.
 * 3. Hands control to `@react-three/drei` `OrbitControls` for free exploration.
 * 4. Smoothly flies to any selected celestial body, frames it ~1/3 from the left edge
 *    for the reading panel, and synchronously tracks its live orbital motion in `useFrame`.
 * 5. Smoothly releases lock back to overview when selection is cleared.
 */
export function CameraRig({ enabled = true }: CameraRigProps = {}) {
  const getThree = useThree((s) => s.get);
  const viewportWidth = useThree((s) => s.size.width);
  const viewportHeight = useThree((s) => s.size.height);

  const viewMode = useCosmicStore((state) => state.viewMode);
  const hasLaunched = useCosmicStore((state) => state.hasLaunched);
  const isLaunching = useCosmicStore((state) => state.isLaunching);
  const selectedBodyId = useCosmicStore((state) => state.selectedBodyId);

  const controlsRef = useRef<OrbitControlsHandle | null>(null);
  const scratchRef = useRef<ScratchPool | null>(null);
  const enabledRef = useRef<boolean>(enabled);

  const modeRef = useRef<RigMode>('earth_spawn');
  const lockedBodyIdRef = useRef<string | null>(null);
  const activeTweenRef = useRef<gsap.core.Tween | null>(null);
  const tweenProgressRef = useRef<TweenProgress>({ progress: 0 });
  const ascendReducedRef = useRef<boolean>(false);
  const startFovRef = useRef<number>(DEFAULT_FOV);
  const currentShiftRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);

  const initializedRef = useRef<boolean>(false);
  const prevViewModeRef = useRef<ViewMode>(viewMode);
  const prevHasLaunchedRef = useRef<boolean>(hasLaunched);
  const prevIsLaunchingRef = useRef<boolean>(isLaunching);
  const prevSelectedBodyIdRef = useRef<string | null>(selectedBodyId);
  const viewportWidthRef = useRef<number>(1280);
  const viewportHeightRef = useRef<number>(720);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  useEffect(() => {
    if (viewportWidth > 0 && viewportHeight > 0) {
      viewportWidthRef.current = viewportWidth;
      viewportHeightRef.current = viewportHeight;
      applyCameraHorizontalOffset(
        getThree().camera,
        viewportWidth,
        viewportHeight,
        currentShiftRef.current
      );
    }
  }, [viewportWidth, viewportHeight, getThree]);

  // Ensure GSAP tweens & camera view offset are always cleaned up on unmount
  useEffect(() => {
    return () => {
      if (activeTweenRef.current) {
        activeTweenRef.current.kill();
        activeTweenRef.current = null;
      }
      const cam = getThree().camera;
      if (isPerspectiveCamera(cam) && cam.view?.enabled) {
        cam.clearViewOffset();
      }
    };
  }, [getThree]);

  // Listen for Deep Space constellation quick-index slew requests from PlanetRail
  useEffect(() => {
    if (viewMode !== 'deep_space' || typeof window === 'undefined') return;

    const handleFocusConstellation = (rawEvent: Event) => {
      const event = rawEvent as CustomEvent<{
        id?: string;
        raHours?: number;
        decDeg?: number;
      }>;
      const raHours = event.detail?.raHours;
      const decDeg = event.detail?.decDeg;
      if (typeof raHours !== 'number' || typeof decDeg !== 'number') return;

      const camera = getThree().camera;
      const scratch = ensureScratch(scratchRef);
      const controls = controlsRef.current;
      const state = useCosmicStore.getState();
      const reduced = isReducedMotionActive(state.reducedMotion);

      if (activeTweenRef.current) {
        activeTweenRef.current.kill();
        activeTweenRef.current = null;
      }

      const [dx, dy, dz] = equatorialToCartesian(raHours, decDeg, 1);
      const radius = clamp(camera.position.length(), 10, 32);
      scratch.startCam.copy(camera.position);
      scratch.destCam.set(-dx * radius, -dy * radius, -dz * radius);
      if (controls) {
        scratch.startTarget.copy(controls.target);
        controls.enabled = false;
      } else {
        scratch.startTarget.set(0, 0, 0);
      }
      scratch.destTarget.set(0, 0, 0);
      startFovRef.current = isPerspectiveCamera(camera) ? camera.fov : DEEP_SPACE_FOV;
      tweenProgressRef.current.progress = 0;
      lockedBodyIdRef.current = null;
      modeRef.current = 'skip_settling';

      activeTweenRef.current = gsap.to(tweenProgressRef.current, {
        progress: 1,
        duration: reduced ? 0.25 : 1.05,
        ease: 'power3.inOut',
        onComplete: () => {
          activeTweenRef.current = null;
          camera.position.copy(scratch.destCam);
          setCameraFov(camera, DEEP_SPACE_FOV);
          const ctrl = controlsRef.current;
          if (ctrl) {
            ctrl.target.copy(scratch.destTarget);
            syncOrbitControlsImmediate(ctrl);
          } else {
            camera.lookAt(scratch.destTarget);
          }
          modeRef.current = 'free';
        },
      });
    };

    window.addEventListener('cosmographia:focus-constellation', handleFocusConstellation);
    return () => {
      window.removeEventListener('cosmographia:focus-constellation', handleFocusConstellation);
    };
  }, [viewMode, getThree]);

  // State-machine orchestration for mount, ascend, skip, body fly-to, release, and view switches
  useEffect(() => {
    const camera = getThree().camera;
    const scratch = ensureScratch(scratchRef);
    const controls = controlsRef.current;
    const state = useCosmicStore.getState();
    const reduced = isReducedMotionActive(state.reducedMotion);

    const killActiveTween = () => {
      if (activeTweenRef.current) {
        activeTweenRef.current.kill();
        activeTweenRef.current = null;
      }
    };

    const beginFlyToBody = (bodyId: string, immediateSnap: boolean) => {
      const body = getCelestialById(bodyId);
      if (!body) {
        lockedBodyIdRef.current = null;
        modeRef.current = 'free';
        return;
      }

      killActiveTween();
      lockedBodyIdRef.current = bodyId;

      const bodyTuple = getBodyPosition(body.id, state.simulationTime);
      scratch.bodyPos.set(bodyTuple[0], bodyTuple[1], bodyTuple[2]);
      computeBodyApproachDirection(
        body,
        scratch.bodyPos,
        camera.position,
        scratch,
        scratch.flyApproachDir
      );

      const desiredShift = computeDesiredDrawerShiftFrac(
        viewportWidthRef.current,
        state.drawerOpen,
        state.drawerTempHidden,
        state.drawerExpanded
      );

      const targetFocusFov =
        viewMode === 'deep_space' && body.equatorial ? DEEP_SPACE_FOCUS_FOV : DEFAULT_FOV;

      if (immediateSnap) {
        computeBodyFocusPose(
          body,
          state.simulationTime,
          viewMode,
          scratch.flyApproachDir,
          scratch,
          scratch.prevBodyPos,
          scratch.destCam,
          scratch.destTarget
        );
        camera.position.copy(scratch.destCam);
        setCameraFov(camera, targetFocusFov);
        currentShiftRef.current = desiredShift;
        applyCameraHorizontalOffset(
          camera,
          viewportWidthRef.current,
          viewportHeightRef.current,
          desiredShift
        );
        if (controls) {
          controls.target.copy(scratch.destTarget);
          syncOrbitControlsImmediate(controls);
        } else {
          camera.lookAt(scratch.destTarget);
        }
        modeRef.current = 'locked_on_body';
        if (!state.hasLaunched) {
          state.setHasLaunched(true);
        }
        return;
      }

      scratch.startCam.copy(camera.position);
      if (controls) {
        scratch.startTarget.copy(controls.target);
        controls.enabled = false;
      } else {
        scratch.startTarget.set(0, 0, 0);
      }
      startFovRef.current = isPerspectiveCamera(camera)
        ? camera.fov
        : viewMode === 'deep_space'
          ? DEEP_SPACE_FOV
          : DEFAULT_FOV;
      tweenProgressRef.current.progress = 0;
      modeRef.current = 'flying_to_body';

      activeTweenRef.current = gsap.to(tweenProgressRef.current, {
        progress: 1,
        duration: reduced ? 0.4 : viewMode === 'deep_space' ? 1.05 : 1.35,
        ease: 'power3.inOut',
        onComplete: () => {
          activeTweenRef.current = null;
          const latest = useCosmicStore.getState();
          const latestBody = lockedBodyIdRef.current
            ? getCelestialById(lockedBodyIdRef.current)
            : undefined;
          if (!latestBody) {
            modeRef.current = 'free';
            return;
          }

          const finalShift = computeDesiredDrawerShiftFrac(
            viewportWidthRef.current,
            latest.drawerOpen,
            latest.drawerTempHidden,
            latest.drawerExpanded
          );
          const finalFov =
            latest.viewMode === 'deep_space' && latestBody.equatorial
              ? DEEP_SPACE_FOCUS_FOV
              : DEFAULT_FOV;
          computeBodyFocusPose(
            latestBody,
            latest.simulationTime,
            latest.viewMode,
            scratch.flyApproachDir,
            scratch,
            scratch.prevBodyPos,
            scratch.destCam,
            scratch.destTarget
          );
          camera.position.copy(scratch.destCam);
          setCameraFov(camera, finalFov);
          currentShiftRef.current = finalShift;
          applyCameraHorizontalOffset(
            camera,
            viewportWidthRef.current,
            viewportHeightRef.current,
            finalShift
          );
          const ctrl = controlsRef.current;
          if (ctrl) {
            ctrl.target.copy(scratch.destTarget);
            syncOrbitControlsImmediate(ctrl);
          } else {
            camera.lookAt(scratch.destTarget);
          }
          modeRef.current = 'locked_on_body';
          if (!latest.hasLaunched) {
            latest.setHasLaunched(true);
          }
        },
      });
    };

    const beginAscend = () => {
      killActiveTween();
      ascendReducedRef.current = reduced;

      computeEarthSpawnPose(
        state.simulationTime,
        scratch,
        scratch.tempA,
        scratch.tempB,
        elapsedRef.current,
        false
      );

      scratch.startCam.copy(camera.position);
      if (controls) {
        scratch.startTarget.copy(controls.target);
        controls.enabled = false;
      } else {
        scratch.startTarget.copy(scratch.tempB);
      }

      // Build cubic Bezier ascend trajectory from Earth stratosphere to Solar Overview
      const earthRadius = getCelestialById('earth')?.renderRadius ?? 0.128;
      scratch.bezierP0.copy(scratch.startCam);
      scratch.bezierP1
        .copy(scratch.earthPos)
        .addScaledVector(scratch.dirFromSun, 4.5 * earthRadius)
        .addScaledVector(scratch.tangent, 4.0 * earthRadius)
        .addScaledVector(WORLD_UP, 5.5 * earthRadius);
      scratch.bezierP2.set(28, 38, 72);
      getOverviewPose('solar', scratch.bezierP3, scratch.destTarget);

      startFovRef.current = isPerspectiveCamera(camera) ? camera.fov : DEFAULT_FOV;
      tweenProgressRef.current.progress = 0;
      modeRef.current = 'ascending';

      activeTweenRef.current = gsap.to(tweenProgressRef.current, {
        progress: 1,
        duration: reduced ? 0.5 : 4.5,
        ease: reduced ? 'power2.out' : 'power2.inOut',
        onComplete: () => {
          activeTweenRef.current = null;
          getOverviewPose('solar', scratch.destCam, scratch.destTarget);
          camera.position.copy(scratch.destCam);
          setCameraFov(camera, DEFAULT_FOV);
          const ctrl = controlsRef.current;
          if (ctrl) {
            ctrl.target.copy(scratch.destTarget);
            syncOrbitControlsImmediate(ctrl);
          } else {
            camera.lookAt(scratch.destTarget);
          }
          modeRef.current = 'free';

          const latest = useCosmicStore.getState();
          if (latest.isLaunching) {
            latest.setIsLaunching(false);
          }
          if (!latest.hasLaunched) {
            latest.setHasLaunched(true);
          }
        },
      });
    };

    const beginSettleToOverview = (
      targetView: ViewMode,
      nextMode: 'skip_settling' | 'releasing_lock',
      durationSec: number
    ) => {
      killActiveTween();
      lockedBodyIdRef.current = null;
      currentShiftRef.current = 0;
      applyCameraHorizontalOffset(
        camera,
        viewportWidthRef.current,
        viewportHeightRef.current,
        0
      );

      scratch.startCam.copy(camera.position);
      if (controls) {
        scratch.startTarget.copy(controls.target);
        controls.enabled = false;
      } else {
        scratch.startTarget.set(0, 0, 0);
      }
      if (targetView === 'deep_space' && nextMode === 'releasing_lock') {
        // Stay aimed at the current sky region while smoothly zooming FOV back out to wide sky view
        scratch.destTarget.set(0, 0, 0);
        if (scratch.startCam.lengthSq() > 1e-4) {
          scratch.destCam.copy(scratch.startCam).normalize().multiplyScalar(18);
        } else {
          getOverviewPose('deep_space', scratch.destCam, scratch.destTarget);
        }
      } else {
        getOverviewPose(targetView, scratch.destCam, scratch.destTarget);
      }
      const targetOverviewFov = targetView === 'deep_space' ? DEEP_SPACE_FOV : DEFAULT_FOV;
      startFovRef.current = isPerspectiveCamera(camera) ? camera.fov : targetOverviewFov;
      tweenProgressRef.current.progress = 0;
      modeRef.current = nextMode;

      activeTweenRef.current = gsap.to(tweenProgressRef.current, {
        progress: 1,
        duration: durationSec,
        ease: nextMode === 'skip_settling' ? 'power3.out' : 'power2.inOut',
        onComplete: () => {
          activeTweenRef.current = null;
          camera.position.copy(scratch.destCam);
          setCameraFov(camera, targetOverviewFov);
          const ctrl = controlsRef.current;
          if (ctrl) {
            ctrl.target.copy(scratch.destTarget);
            syncOrbitControlsImmediate(ctrl);
          } else {
            camera.lookAt(scratch.destTarget);
          }
          modeRef.current = 'free';
        },
      });
    };

    // 1. Initial mount setup
    if (!initializedRef.current) {
      initializedRef.current = true;
      prevViewModeRef.current = viewMode;
      prevHasLaunchedRef.current = hasLaunched;
      prevIsLaunchingRef.current = isLaunching;
      prevSelectedBodyIdRef.current = selectedBodyId;

      if (selectedBodyId !== null) {
        beginFlyToBody(selectedBodyId, true);
        return;
      }

      if (viewMode === 'solar' && !hasLaunched && !isLaunching) {
        computeEarthSpawnPose(
          state.simulationTime,
          scratch,
          scratch.destCam,
          scratch.destTarget,
          0,
          false
        );
        camera.position.copy(scratch.destCam);
        setCameraFov(camera, DEFAULT_FOV);
        if (controls) {
          controls.enabled = false;
          controls.target.copy(scratch.destTarget);
          syncOrbitControlsImmediate(controls);
        } else {
          camera.lookAt(scratch.destTarget);
        }
        modeRef.current = 'earth_spawn';
        return;
      }

      if (viewMode === 'solar' && !hasLaunched && isLaunching) {
        computeEarthSpawnPose(
          state.simulationTime,
          scratch,
          scratch.destCam,
          scratch.destTarget,
          0,
          false
        );
        camera.position.copy(scratch.destCam);
        if (controls) {
          controls.target.copy(scratch.destTarget);
        }
        beginAscend();
        return;
      }

      getOverviewPose(viewMode, scratch.destCam, scratch.destTarget);
      camera.position.copy(scratch.destCam);
      setCameraFov(camera, DEFAULT_FOV);
      if (controls) {
        controls.target.copy(scratch.destTarget);
        syncOrbitControlsImmediate(controls);
      } else {
        camera.lookAt(scratch.destTarget);
      }
      modeRef.current = 'free';
      return;
    }

    const prevViewMode = prevViewModeRef.current;
    const prevHasLaunched = prevHasLaunchedRef.current;
    const prevIsLaunching = prevIsLaunchingRef.current;
    const prevSelectedBodyId = prevSelectedBodyIdRef.current;

    prevViewModeRef.current = viewMode;
    prevHasLaunchedRef.current = hasLaunched;
    prevIsLaunchingRef.current = isLaunching;
    prevSelectedBodyIdRef.current = selectedBodyId;

    // 2. View mode transition (e.g. Solar <-> Milky Way <-> Deep Space)
    if (viewMode !== prevViewMode) {
      killActiveTween();
      getOverviewPose(viewMode, scratch.destCam, scratch.destTarget);
      camera.position.copy(scratch.destCam);
      setCameraFov(camera, viewMode === 'deep_space' ? DEEP_SPACE_FOV : DEFAULT_FOV);
      if (controls) {
        controls.target.copy(scratch.destTarget);
        syncOrbitControlsImmediate(controls);
      } else {
        camera.lookAt(scratch.destTarget);
      }
      currentShiftRef.current = 0;
      applyCameraHorizontalOffset(
        camera,
        viewportWidthRef.current,
        viewportHeightRef.current,
        0
      );

      if (selectedBodyId !== null) {
        beginFlyToBody(selectedBodyId, false);
      } else {
        lockedBodyIdRef.current = null;
        modeRef.current = 'free';
      }
      return;
    }

    // 3. Celestial body selection changed
    if (selectedBodyId !== prevSelectedBodyId) {
      if (selectedBodyId !== null) {
        beginFlyToBody(selectedBodyId, false);
        return;
      }

      if (viewMode === 'solar' && !hasLaunched && !isLaunching) {
        modeRef.current = 'earth_spawn';
        return;
      }

      beginSettleToOverview(viewMode, 'releasing_lock', reduced ? 0.35 : 1.1);
      return;
    }

    // 4. Ascend started from Earth Spawn
    if (viewMode === 'solar' && !hasLaunched && isLaunching && !prevIsLaunching) {
      beginAscend();
      return;
    }

    // 5. Ascend skipped or bypassed directly to launched state
    if (hasLaunched && !prevHasLaunched && viewMode === 'solar') {
      if (modeRef.current === 'ascending' || modeRef.current === 'earth_spawn') {
        beginSettleToOverview('solar', 'skip_settling', reduced ? 0.2 : 0.42);
      }
    }
  }, [viewMode, hasLaunched, isLaunching, selectedBodyId, getThree]);

  useFrame((r3fState, rawDelta) => {
    const camera = r3fState.camera;
    const dt = Math.min(rawDelta, 0.1);
    elapsedRef.current += dt;

    const scratch = ensureScratch(scratchRef);
    const controls = controlsRef.current;
    const state = useCosmicStore.getState();
    const mode = modeRef.current;

    // Keep OrbitControls strictly yielded during automated camera choreography,
    // and disable panning while locked on a body so 360° inspection stays centered on it.
    if (controls) {
      const shouldEnableControls =
        enabledRef.current && (mode === 'free' || mode === 'locked_on_body');
      if (controls.enabled !== shouldEnableControls) {
        controls.enabled = shouldEnableControls;
      }
      const shouldEnablePan =
        state.viewMode !== 'deep_space' && mode !== 'locked_on_body';
      if (controls.enablePan !== shouldEnablePan) {
        controls.enablePan = shouldEnablePan;
      }
    }

    // Smoothly interpolate off-axis horizontal frustum shift for the right-hand InspectDrawer
    const targetShiftFrac =
      mode === 'locked_on_body' || mode === 'flying_to_body'
        ? computeDesiredDrawerShiftFrac(
            viewportWidthRef.current,
            state.drawerOpen,
            state.drawerTempHidden,
            state.drawerExpanded
          )
        : 0;
    const shiftDiff = targetShiftFrac - currentShiftRef.current;
    if (Math.abs(shiftDiff) > 1e-4) {
      const reduced = isReducedMotionActive(state.reducedMotion);
      const blend = reduced ? 1 : 1 - Math.exp(-9 * dt);
      const nextShift =
        Math.abs(shiftDiff) < 5e-4 ? targetShiftFrac : currentShiftRef.current + shiftDiff * blend;
      currentShiftRef.current = nextShift;
      applyCameraHorizontalOffset(
        camera,
        viewportWidthRef.current,
        viewportHeightRef.current,
        nextShift
      );
    }

    if (mode === 'earth_spawn') {
      const reduced = isReducedMotionActive(state.reducedMotion);
      computeEarthSpawnPose(
        state.simulationTime,
        scratch,
        scratch.destCam,
        scratch.destTarget,
        elapsedRef.current,
        !reduced
      );
      camera.position.copy(scratch.destCam);
      setCameraFov(camera, DEFAULT_FOV);
      if (controls) {
        controls.target.copy(scratch.destTarget);
      }
      camera.lookAt(scratch.destTarget);
      return;
    }

    if (mode === 'ascending') {
      const p = clamp(tweenProgressRef.current.progress, 0, 1);
      const reduced = ascendReducedRef.current;

      if (reduced) {
        scratch.tempB.lerpVectors(scratch.startCam, scratch.bezierP3, p);
        camera.position.copy(scratch.tempB);
        scratch.tempA.lerpVectors(scratch.startTarget, scratch.destTarget, p);
        setCameraFov(camera, DEFAULT_FOV);
      } else {
        // Cubic Bezier curve pulling out from Earth's stratosphere into Solar Overview
        evaluateCubicBezier(
          scratch.bezierP0,
          scratch.bezierP1,
          scratch.bezierP2,
          scratch.bezierP3,
          p,
          scratch.tempB
        );

        // Phase 1 (0 - 1.5s, p in 0..0.33): subtle stratospheric launch rumble scaled to Earth radius
        if (p < 0.34) {
          const earthRadius = getCelestialById('earth')?.renderRadius ?? 0.128;
          const phase = p / 0.34;
          const envelope = Math.sin(Math.PI * phase);
          const shakeAmp = 0.028 * earthRadius * envelope * envelope;
          const t = elapsedRef.current;
          scratch.tempB.x += Math.sin(t * 47.0) * shakeAmp;
          scratch.tempB.y += Math.cos(t * 53.0) * shakeAmp * 0.75;
          scratch.tempB.z += Math.sin(t * 41.0) * shakeAmp;
        }

        camera.position.copy(scratch.tempB);

        // FOV widens 45 -> 58 during atmospheric break-out, then settles smoothly back to 45
        const fovPulse =
          p < 0.38
            ? smoothstep(0, 0.38, p)
            : 1 - smoothstep(0.38, 1.0, p);
        setCameraFov(
          camera,
          DEFAULT_FOV + (ASCEND_PEAK_FOV - DEFAULT_FOV) * fovPulse
        );

        // Look-at smoothly transitions from Earth limb to the Solar System center
        const lookBlend = smoothstep(0.18, 0.85, p);
        scratch.tempA.lerpVectors(
          scratch.startTarget,
          scratch.destTarget,
          lookBlend
        );
      }

      if (controls) {
        controls.target.copy(scratch.tempA);
      }
      camera.lookAt(scratch.tempA);
      return;
    }

    if (mode === 'skip_settling' || mode === 'releasing_lock') {
      const p = clamp(tweenProgressRef.current.progress, 0, 1);
      if (state.viewMode === 'deep_space') {
        // Spherical arc slew around origin so switching constellations never passes through (0,0,0)
        const startR = Math.max(1, scratch.startCam.length());
        const destR = Math.max(1, scratch.destCam.length());
        const r = THREE.MathUtils.lerp(startR, destR, p);
        scratch.tempB.lerpVectors(scratch.startCam, scratch.destCam, p);
        if (scratch.tempB.lengthSq() < 1e-4) {
          scratch.tempB.set(0, 1, 0);
        }
        scratch.tempB.normalize().multiplyScalar(r);
      } else {
        scratch.tempB.lerpVectors(scratch.startCam, scratch.destCam, p);
      }
      camera.position.copy(scratch.tempB);
      scratch.tempA.lerpVectors(scratch.startTarget, scratch.destTarget, p);
      const targetFov = state.viewMode === 'deep_space' ? DEEP_SPACE_FOV : DEFAULT_FOV;
      const fov = THREE.MathUtils.lerp(startFovRef.current, targetFov, p);
      setCameraFov(camera, fov);

      if (controls) {
        controls.target.copy(scratch.tempA);
      }
      camera.lookAt(scratch.tempA);
      return;
    }

    if (mode === 'flying_to_body') {
      const bodyId = lockedBodyIdRef.current;
      const body = bodyId ? getCelestialById(bodyId) : undefined;
      if (!body) {
        modeRef.current = 'free';
        return;
      }

      const p = clamp(tweenProgressRef.current.progress, 0, 1);

      // Recompute live orbital destination so moving planets/moons are met with zero snap
      computeBodyFocusPose(
        body,
        state.simulationTime,
        state.viewMode,
        scratch.flyApproachDir,
        scratch,
        scratch.prevBodyPos,
        scratch.destCam,
        scratch.destTarget
      );

      if (state.viewMode === 'deep_space' && body.equatorial) {
        // Smooth spherical arc slew around (0, 0, 0) + telescopic FOV zoom straight onto the J2000 object
        const startR = Math.max(1, scratch.startCam.length());
        const destR = Math.max(1, scratch.destCam.length());
        const r = THREE.MathUtils.lerp(startR, destR, p);
        scratch.tempB.lerpVectors(scratch.startCam, scratch.destCam, p);
        if (scratch.tempB.lengthSq() < 1e-4) {
          scratch.tempB.set(0, 1, 0);
        }
        scratch.tempB.normalize().multiplyScalar(r);
        camera.position.copy(scratch.tempB);
        scratch.tempA.lerpVectors(scratch.startTarget, scratch.destTarget, p);
        const fov = THREE.MathUtils.lerp(startFovRef.current, DEEP_SPACE_FOCUS_FOV, p);
        setCameraFov(camera, fov);
      } else {
        scratch.tempB.lerpVectors(scratch.startCam, scratch.destCam, p);

        // Gentle upward arc on long interplanetary hops to avoid clipping through the Sun
        if (!isReducedMotionActive(state.reducedMotion)) {
          const hopDistance = scratch.startCam.distanceTo(scratch.destCam);
          const arcLift = Math.min(hopDistance * 0.12, 10) * Math.sin(Math.PI * p);
          scratch.tempB.y += arcLift;
        }

        camera.position.copy(scratch.tempB);
        scratch.tempA.lerpVectors(scratch.startTarget, scratch.destTarget, p);
        const fov = THREE.MathUtils.lerp(startFovRef.current, DEFAULT_FOV, p);
        setCameraFov(camera, fov);
      }

      if (controls) {
        controls.target.copy(scratch.tempA);
      }
      camera.lookAt(scratch.tempA);
      return;
    }

    if (mode === 'locked_on_body') {
      const bodyId = lockedBodyIdRef.current;
      if (!bodyId) {
        modeRef.current = 'free';
        return;
      }

      // In Deep Space Sphere mode, objects are fixed on the J2000 sky dome around (0, 0, 0)
      if (state.viewMode === 'deep_space') {
        if (controls) {
          controls.target.set(0, 0, 0);
        }
        return;
      }

      // Synchronously track live orbital motion delta from `orbits.ts` while keeping
      // OrbitControls.target strictly pinned to the planet's exact 3D center.
      const tuple = getBodyPosition(bodyId, state.simulationTime);
      scratch.bodyPos.set(tuple[0], tuple[1], tuple[2]);
      scratch.delta.subVectors(scratch.bodyPos, scratch.prevBodyPos);

      if (scratch.delta.lengthSq() > 1e-12) {
        camera.position.add(scratch.delta);
        scratch.prevBodyPos.copy(scratch.bodyPos);
      }
      if (controls) {
        controls.target.copy(scratch.bodyPos);
      }
    }
  });

  const minDistance =
    viewMode === 'deep_space' ? 0.5 : viewMode === 'milky_way' ? 4 : 0.04;
  const maxDistance =
    viewMode === 'deep_space' ? 58 : viewMode === 'milky_way' ? 280 : 420;

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.06}
      enablePan={viewMode !== 'deep_space'}
      rotateSpeed={0.65}
      zoomSpeed={0.85}
      panSpeed={0.75}
      minDistance={minDistance}
      maxDistance={maxDistance}
    />
  );
}

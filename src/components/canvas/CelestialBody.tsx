'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { computeSolarLabelVisibility, getBodyPosition } from '@/lib/orbits';
import { degToRad } from '@/lib/astro';
import { getPlanetTexturePath, loadOptionalTexture } from '@/lib/assets';
import {
  createEarthAtmosphereMaterial,
  createSunCoronaMaterial,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialBeaconState, CelestialNode } from '@/types/cosmic';

export interface CelestialBodyProps {
  node: CelestialNode;
  beaconState?: CelestialBeaconState;
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function nextRand(seed: { value: number }): number {
  seed.value = (Math.imul(seed.value, 1664525) + 1013904223) >>> 0;
  return seed.value / 4294967296;
}

function createProceduralPlanetTexture(
  node: CelestialNode
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const seed = { value: hashSeed(node.id) };
  const baseColor = new THREE.Color(node.themeColor);
  const accentColor = new THREE.Color(node.accentColor);

  // Base fill
  ctx.fillStyle = `#${baseColor.getHexString()}`;
  ctx.fillRect(0, 0, width, height);

  if (node.id === 'sun') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#ffd479');
    grad.addColorStop(0.5, '#ff9d2e');
    grad.addColorStop(1, '#ffd479');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    for (let i = 0; i < 160; i += 1) {
      const x = nextRand(seed) * width;
      const y = nextRand(seed) * height;
      const r = 3 + nextRand(seed) * 14;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(255, 245, 200, 0.22)' : 'rgba(230, 92, 0, 0.2)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (node.id === 'earth') {
    // Deep ocean gradient
    const ocean = ctx.createLinearGradient(0, 0, 0, height);
    ocean.addColorStop(0, '#dbeafe');
    ocean.addColorStop(0.12, '#1d4ed8');
    ocean.addColorStop(0.5, '#0f3a7d');
    ocean.addColorStop(0.88, '#1d4ed8');
    ocean.addColorStop(1, '#dbeafe');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, width, height);

    // Stylized landmass patches
    for (let i = 0; i < 42; i += 1) {
      const x = nextRand(seed) * width;
      const y = height * 0.16 + nextRand(seed) * height * 0.68;
      const rx = 8 + nextRand(seed) * 24;
      const ry = 5 + nextRand(seed) * 14;
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(34, 139, 94, 0.78)' : 'rgba(62, 130, 88, 0.72)';
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, nextRand(seed) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (
    node.id === 'jupiter' ||
    node.id === 'saturn' ||
    node.id === 'uranus' ||
    node.id === 'neptune'
  ) {
    // Banded gas / ice giant atmosphere
    const bandCount = node.id === 'jupiter' ? 18 : 12;
    for (let b = 0; b < bandCount; b += 1) {
      const y = (b / bandCount) * height;
      const bandH = height / bandCount + 2;
      const mix = nextRand(seed);
      const bandColor = baseColor.clone().lerp(accentColor, mix * 0.75);
      if (node.id === 'jupiter' && b % 3 === 0) {
        bandColor.multiplyScalar(0.76);
      }
      ctx.fillStyle = `#${bandColor.getHexString()}`;
      ctx.fillRect(0, y, width, bandH);
    }

    // Great Red Spot on Jupiter
    if (node.id === 'jupiter') {
      ctx.fillStyle = 'rgba(194, 65, 36, 0.82)';
      ctx.beginPath();
      ctx.ellipse(width * 0.62, height * 0.62, 18, 10, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Rocky terrestrial / cratered surface (Mercury, Venus, Mars, Moon)
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, `#${accentColor.getHexString()}`);
    grad.addColorStop(0.2, `#${baseColor.getHexString()}`);
    grad.addColorStop(0.8, `#${baseColor.getHexString()}`);
    grad.addColorStop(1, `#${accentColor.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    for (let i = 0; i < 65; i += 1) {
      const x = nextRand(seed) * width;
      const y = nextRand(seed) * height;
      const r = 2 + nextRand(seed) * 10;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createEarthCloudTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const seed = { value: hashSeed('earth-clouds-v1') };
  ctx.clearRect(0, 0, width, height);

  for (let i = 0; i < 95; i += 1) {
    const x = nextRand(seed) * width;
    const y = nextRand(seed) * height;
    const rx = 8 + nextRand(seed) * 26;
    const ry = 2 + nextRand(seed) * 7;
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.12 + nextRand(seed) * 0.24).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (nextRand(seed) - 0.5) * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createSaturnRingTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const width = 256;
  const height = 16;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0.0, 'rgba(214, 194, 148, 0.0)');
  grad.addColorStop(0.08, 'rgba(214, 194, 148, 0.35)');
  grad.addColorStop(0.24, 'rgba(240, 224, 182, 0.78)');
  grad.addColorStop(0.46, 'rgba(225, 204, 158, 0.72)');
  // Cassini Division gap
  grad.addColorStop(0.55, 'rgba(20, 20, 28, 0.08)');
  grad.addColorStop(0.61, 'rgba(20, 20, 28, 0.1)');
  grad.addColorStop(0.66, 'rgba(238, 222, 184, 0.68)');
  grad.addColorStop(0.86, 'rgba(196, 178, 140, 0.45)');
  grad.addColorStop(1.0, 'rgba(196, 178, 140, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createRingLineObject(
  radius: number,
  color: string,
  opacity: number,
  dashed: boolean
): THREE.LineLoop | THREE.LineSegments {
  const segments = dashed ? 48 : 64;
  if (dashed) {
    const positions = new Float32Array((segments / 2) * 2 * 3);
    let idx = 0;
    for (let i = 0; i < segments; i += 2) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      positions[idx++] = Math.cos(a0) * radius;
      positions[idx++] = 0;
      positions[idx++] = Math.sin(a0) * radius;
      positions[idx++] = Math.cos(a1) * radius;
      positions[idx++] = 0;
      positions[idx++] = Math.sin(a1) * radius;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    return new THREE.LineSegments(geometry, material);
  }

  const positions = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = Math.sin(angle) * radius;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.LineLoop(geometry, material);
}

export function CelestialBody({
  node,
  beaconState = 'lit',
}: CelestialBodyProps) {
  const groupRef = useRef<THREE.Group>(null);
  const spinGroupRef = useRef<THREE.Group>(null);
  const cloudsRef = useRef<THREE.Mesh>(null);
  const coronaMeshRef = useRef<THREE.Mesh>(null);
  const beaconPinRef = useRef<THREE.Mesh>(null);
  const labelWrapperRef = useRef<HTMLDivElement>(null);
  const labelAnchorRef = useRef<HTMLDivElement>(null);
  const labelStemRef = useRef<HTMLDivElement>(null);
  const labelButtonRef = useRef<HTMLButtonElement>(null);
  const labelOcclusionVisRef = useRef<number>(1);

  const selectedBodyId = useCosmicStore((s) => s.selectedBodyId);
  const hoveredBodyId = useCosmicStore((s) => s.hoveredBodyId);
  const hasLaunched = useCosmicStore((s) => s.hasLaunched);
  const isOverlayModalOpen = useCosmicStore(
    (s) =>
      s.starMapOpen ||
      s.creditsOpen ||
      s.adminAuthModalOpen ||
      s.adminConsoleOpen
  );
  const selectBody = useCosmicStore((s) => s.selectBody);
  const setHoveredBody = useCosmicStore((s) => s.setHoveredBody);

  const isSelected = selectedBodyId === node.id;
  const isHovered = hoveredBodyId === node.id;

  const [remoteAlbedo, setRemoteAlbedo] = useState<THREE.Texture | null>(null);
  const [remoteClouds, setRemoteClouds] = useState<THREE.Texture | null>(null);

  // Load optional 2K/4K WebP albedo texture from R2 (silent fallback if unset/failed)
  useEffect(() => {
    if (!node.textureKey) return;

    let cancelled = false;
    let loadedTexture: THREE.Texture | null = null;
    const path = getPlanetTexturePath(
      node.textureKey,
      'albedo',
      node.textureResolution ?? '2k'
    );

    void loadOptionalTexture(path).then((texture) => {
      if (cancelled) {
        texture?.dispose();
        return;
      }
      if (texture) {
        texture.colorSpace = THREE.SRGBColorSpace;
        loadedTexture = texture;
        setRemoteAlbedo(texture);
      }
    });

    return () => {
      cancelled = true;
      loadedTexture?.dispose();
    };
  }, [node.textureKey, node.textureResolution]);

  // Load optional Earth clouds texture
  useEffect(() => {
    if (node.id !== 'earth') return;

    let cancelled = false;
    let loadedTexture: THREE.Texture | null = null;
    const path = getPlanetTexturePath('earth', 'clouds', '4k');

    void loadOptionalTexture(path).then((texture) => {
      if (cancelled) {
        texture?.dispose();
        return;
      }
      if (texture) {
        texture.colorSpace = THREE.SRGBColorSpace;
        loadedTexture = texture;
        setRemoteClouds(texture);
      }
    });

    return () => {
      cancelled = true;
      loadedTexture?.dispose();
    };
  }, [node.id]);

  // Deterministic procedural fallback textures (disposed on unmount)
  const proceduralAlbedo = useMemo(
    () => (node.category === 'station' ? null : createProceduralPlanetTexture(node)),
    [node]
  );

  const proceduralClouds = useMemo(
    () => (node.id === 'earth' ? createEarthCloudTexture() : null),
    [node.id]
  );

  const saturnRingTexture = useMemo(
    () => (node.id === 'saturn' ? createSaturnRingTexture() : null),
    [node.id]
  );

  useEffect(() => {
    return () => {
      proceduralAlbedo?.dispose();
    };
  }, [proceduralAlbedo]);

  useEffect(() => {
    return () => {
      proceduralClouds?.dispose();
    };
  }, [proceduralClouds]);

  useEffect(() => {
    return () => {
      saturnRingTexture?.dispose();
    };
  }, [saturnRingTexture]);

  // Custom logdepthbuf shaders for Sun corona and Earth/Venus atmosphere
  const sunCoronaMaterial = useMemo(
    () =>
      node.id === 'sun'
        ? createSunCoronaMaterial({
            coreColor: node.themeColor,
            edgeColor: node.accentColor,
          })
        : null,
    [node.id, node.themeColor, node.accentColor]
  );

  const atmosphereMaterial = useMemo(() => {
    if (node.id === 'earth') {
      return createEarthAtmosphereMaterial({
        glowColor: '#4BA3FF',
        intensity: 0.72,
      });
    }
    if (node.id === 'venus') {
      return createEarthAtmosphereMaterial({
        glowColor: '#F59E0B',
        intensity: 0.35,
      });
    }
    return null;
  }, [node.id]);

  useEffect(() => {
    return () => {
      sunCoronaMaterial?.dispose();
    };
  }, [sunCoronaMaterial]);

  useEffect(() => {
    return () => {
      atmosphereMaterial?.dispose();
    };
  }, [atmosphereMaterial]);

  // Saturn planar ring geometry with radial UV mapping
  const saturnRingGeometry = useMemo(() => {
    if (node.id !== 'saturn') return null;
    const innerR = node.renderRadius * 1.32;
    const outerR = node.renderRadius * 2.38;
    const geom = new THREE.RingGeometry(innerR, outerR, 96, 1);
    const pos = geom.attributes.position;
    const uv = geom.attributes.uv;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const dist = Math.hypot(x, y);
      const u = (dist - innerR) / (outerR - innerR);
      uv.setXY(i, u, 0.5);
    }
    uv.needsUpdate = true;
    return geom;
  }, [node.id, node.renderRadius]);

  useEffect(() => {
    return () => {
      saturnRingGeometry?.dispose();
    };
  }, [saturnRingGeometry]);

  // Beacon ring object reflecting 3 content states (lit | draft_only | uncharted)
  const beaconRingObject = useMemo(() => {
    const ringRadius = Math.max(node.renderRadius * 1.38, node.renderRadius + 0.32);
    if (beaconState === 'draft_only') {
      return createRingLineObject(ringRadius, '#F59E0B', 0.82, true);
    }
    if (beaconState === 'uncharted') {
      return createRingLineObject(ringRadius, '#64748B', 0.3, false);
    }
    return createRingLineObject(ringRadius, '#F8FAFC', 0.42, false);
  }, [node.renderRadius, beaconState]);

  useEffect(() => {
    return () => {
      beaconRingObject.geometry.dispose();
      const mat = beaconRingObject.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else {
        mat.dispose();
      }
    };
  }, [beaconRingObject]);

  // Initial deterministic position
  const initialPosition = useMemo(
    () => getBodyPosition(node.id, 0),
    [node.id]
  );

  const axialTiltRad = degToRad(node.orbital?.axialTiltDeg ?? 0);
  const activeAlbedo = remoteAlbedo ?? proceduralAlbedo;
  const activeClouds = remoteClouds ?? proceduralClouds;

  // Visual clearance radius (Saturn includes inner ring clearance so callout never touches rings)
  const labelClearanceRadius =
    node.id === 'saturn' ? node.renderRadius * 1.45 : node.renderRadius;

  // Per-frame orbital placement, axial spin, 3D occlusion & screen-space callout positioning (zero allocations)
  useFrame(({ camera, size }, delta) => {
    const state = useCosmicStore.getState();
    const dt = Math.min(delta, 0.1);

    const pos = getBodyPosition(node.id, state.simulationTime);
    if (groupRef.current) {
      groupRef.current.position.set(pos[0], pos[1], pos[2]);
    }

    const labelWrapper = labelWrapperRef.current;
    if (labelWrapper) {
      const targetVis = computeSolarLabelVisibility(
        node.id,
        camera.position.x,
        camera.position.y,
        camera.position.z,
        pos[0],
        pos[1],
        pos[2],
        node.renderRadius * 0.5,
        state.simulationTime
      );
      const blend = 1 - Math.exp(-dt * 14);
      const nextVis =
        labelOcclusionVisRef.current +
        (targetVis - labelOcclusionVisRef.current) * blend;
      labelOcclusionVisRef.current = nextVis;

      if (nextVis < 0.01) {
        labelWrapper.style.opacity = '0';
        labelWrapper.style.visibility = 'hidden';
      } else {
        labelWrapper.style.opacity = nextVis.toFixed(3);
        labelWrapper.style.visibility = 'visible';
      }

      if (labelButtonRef.current) {
        labelButtonRef.current.style.pointerEvents =
          nextVis > 0.15 ? 'auto' : 'none';
      }

      // Compute exact projected screen-space pixel radius so the upper-right callout
      // stays strictly outside the planet silhouette at every zoom level.
      const dx = pos[0] - camera.position.x;
      const dy = pos[1] - camera.position.y;
      const dz = pos[2] - camera.position.z;
      const camDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const fovDeg =
        camera instanceof THREE.PerspectiveCamera ? camera.fov : 45;
      const halfFovTan = Math.tan((fovDeg * Math.PI) / 360);
      const screenRadiusPx =
        camDist > 1e-4 && halfFovTan > 1e-4
          ? (labelClearanceRadius / (camDist * halfFovTan)) * (size.height * 0.5)
          : 0;

      const maxOffset = Math.max(24, size.height * 0.34);
      const offsetPx = Math.min(
        Math.max(screenRadiusPx * 0.8 + 13, 16),
        maxOffset
      );

      if (labelAnchorRef.current) {
        labelAnchorRef.current.style.transform = `translate3d(${offsetPx.toFixed(1)}px, ${(-offsetPx).toFixed(1)}px, 0) translateY(-100%)`;
      }

      if (labelStemRef.current) {
        const gapPx = Math.max(screenRadiusPx * 0.78 + 4, 5);
        const stemLen = Math.max(0, (offsetPx - 1 - gapPx) * Math.SQRT2);
        const stemAlpha = Math.max(0, Math.min(1, 1 - (screenRadiusPx - 8) / 16));
        labelStemRef.current.style.transform = `translate3d(${gapPx.toFixed(1)}px, ${(-gapPx).toFixed(1)}px, 0) rotate(-45deg)`;
        labelStemRef.current.style.width = `${stemLen.toFixed(1)}px`;
        labelStemRef.current.style.opacity =
          stemAlpha < 0.02 || stemLen < 2 ? '0' : stemAlpha.toFixed(2);
      }
    }

    if (spinGroupRef.current && !state.reducedMotion && !state.isTimePaused) {
      const periodHours = node.orbital?.rotationPeriodHours;
      if (periodHours && periodHours !== 0) {
        const direction = periodHours > 0 ? 1 : -1;
        const speed = Math.min(0.45, Math.max(0.05, 8 / Math.abs(periodHours)));
        spinGroupRef.current.rotation.y += direction * speed * dt;
      } else if (node.category === 'station') {
        spinGroupRef.current.rotation.y += 0.25 * dt;
      }
    }

    if (cloudsRef.current && !state.reducedMotion && !state.isTimePaused) {
      cloudsRef.current.rotation.y += 0.045 * dt;
    }

    if (coronaMeshRef.current && !state.reducedMotion) {
      const mat = coronaMeshRef.current.material;
      if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uTime) {
        mat.uniforms.uTime.value += dt;
      }
    }

    if (beaconPinRef.current && !state.reducedMotion) {
      const pulse = 1 + Math.sin(state.simulationTime * 0.4) * 0.14;
      beaconPinRef.current.scale.setScalar(pulse);
    }
  });

  const handlePointerOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    setHoveredBody(node.id);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'pointer';
    }
  };

  const handlePointerOut = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    if (useCosmicStore.getState().hoveredBodyId === node.id) {
      setHoveredBody(null);
    }
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'auto';
    }
  };

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    selectBody(node.id);
  };

  const showLabel =
    !isOverlayModalOpen &&
    hasLaunched &&
    (isHovered || isSelected || node.category === 'planet' || node.category === 'star');
  const isUncharted = beaconState === 'uncharted';
  const isDraftOnly = beaconState === 'draft_only';

  return (
    <group ref={groupRef} position={initialPosition} name={`celestial-${node.id}`}>
      {/* Invisible enlarged raycast hit sphere scaled by catalog hitboxRadius */}
      <mesh
        name={`hitbox-${node.id}`}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <sphereGeometry args={[node.hitboxRadius, 16, 16]} />
        <meshBasicMaterial
          transparent
          opacity={0}
          depthWrite={false}
          colorWrite={false}
        />
      </mesh>

      {/* Tilted & rotating body assembly */}
      <group rotation={[0, 0, axialTiltRad]}>
        <group ref={spinGroupRef}>
          {node.category === 'station' ? (
            /* Stylized ISS orbital station assembly */
            <group>
              <mesh>
                <cylinderGeometry
                  args={[node.renderRadius * 0.22, node.renderRadius * 0.22, node.renderRadius * 1.9, 12]}
                />
                <meshStandardMaterial
                  color="#E2E8F0"
                  metalness={0.75}
                  roughness={0.28}
                />
              </mesh>
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <boxGeometry
                  args={[node.renderRadius * 0.14, node.renderRadius * 3.4, node.renderRadius * 0.14]}
                />
                <meshStandardMaterial
                  color="#94A3B8"
                  metalness={0.7}
                  roughness={0.35}
                />
              </mesh>
              {/* Solar array wings */}
              <mesh position={[-node.renderRadius * 1.15, 0, 0]}>
                <boxGeometry
                  args={[node.renderRadius * 1.1, node.renderRadius * 0.04, node.renderRadius * 1.65]}
                />
                <meshStandardMaterial
                  color="#0EA5E9"
                  emissive="#0284C7"
                  emissiveIntensity={0.45}
                  metalness={0.6}
                  roughness={0.25}
                />
              </mesh>
              <mesh position={[node.renderRadius * 1.15, 0, 0]}>
                <boxGeometry
                  args={[node.renderRadius * 1.1, node.renderRadius * 0.04, node.renderRadius * 1.65]}
                />
                <meshStandardMaterial
                  color="#0EA5E9"
                  emissive="#0284C7"
                  emissiveIntensity={0.45}
                  metalness={0.6}
                  roughness={0.25}
                />
              </mesh>
            </group>
          ) : node.id === 'sun' ? (
            /* Sun photosphere + additive logdepthbuf corona shell */
            <>
              <mesh>
                <sphereGeometry args={[node.renderRadius, 48, 48]} />
                <meshStandardMaterial
                  map={activeAlbedo ?? undefined}
                  color="#FFE29A"
                  emissive="#FF9E2C"
                  emissiveIntensity={1.65}
                  roughness={0.4}
                  toneMapped={false}
                />
              </mesh>
              {sunCoronaMaterial && (
                <mesh ref={coronaMeshRef} scale={1.18} material={sunCoronaMaterial}>
                  <sphereGeometry args={[node.renderRadius, 36, 36]} />
                </mesh>
              )}
            </>
          ) : (
            /* Standard planet / moon sphere */
            <mesh>
              <sphereGeometry args={[node.renderRadius, 40, 40]} />
              <meshStandardMaterial
                map={activeAlbedo ?? undefined}
                color={
                  isUncharted && !isHovered && !isSelected
                    ? '#8896ab'
                    : activeAlbedo
                      ? '#ffffff'
                      : node.themeColor
                }
                roughness={node.id === 'earth' ? 0.62 : 0.82}
                metalness={0.08}
                emissive={isHovered || isSelected ? node.themeColor : '#000000'}
                emissiveIntensity={isHovered || isSelected ? 0.18 : 0}
              />
            </mesh>
          )}

          {/* Earth rotating cloud shell */}
          {node.id === 'earth' && activeClouds && (
            <mesh ref={cloudsRef}>
              <sphereGeometry args={[node.renderRadius * 1.018, 36, 36]} />
              <meshStandardMaterial
                map={activeClouds}
                transparent
                opacity={0.62}
                depthWrite={false}
                roughness={0.9}
              />
            </mesh>
          )}

          {/* Earth / Venus Fresnel atmosphere glow (logdepthbuf shader) */}
          {atmosphereMaterial && (
            <mesh scale={node.id === 'earth' ? 1.075 : 1.05} material={atmosphereMaterial}>
              <sphereGeometry args={[node.renderRadius, 36, 36]} />
            </mesh>
          )}

          {/* Saturn multi-band icy rings */}
          {node.id === 'saturn' && saturnRingGeometry && (
            <mesh geometry={saturnRingGeometry} rotation={[Math.PI / 2, 0, 0]}>
              <meshStandardMaterial
                map={saturnRingTexture ?? undefined}
                color="#F5E6C4"
                transparent
                opacity={0.86}
                side={THREE.DoubleSide}
                depthWrite={false}
                roughness={0.7}
              />
            </mesh>
          )}

          {/* Uranus subtle equatorial ice ring */}
          {node.id === 'uranus' && (
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <ringGeometry
                args={[node.renderRadius * 1.48, node.renderRadius * 1.66, 64]}
              />
              <meshBasicMaterial
                color="#7DD3FC"
                transparent
                opacity={0.28}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
          )}

          {/* Uncharted dim wireframe overlay */}
          {isUncharted && (
            <mesh scale={1.06}>
              <icosahedronGeometry args={[node.renderRadius, 1]} />
              <meshBasicMaterial
                color="#64748B"
                wireframe
                transparent
                opacity={isHovered || isSelected ? 0.45 : 0.22}
                depthWrite={false}
              />
            </mesh>
          )}
        </group>
      </group>

      {/* 3-State Content Beacon Ring & Polar Indicator (scaled proportionally to true renderRadius) */}
      {(hasLaunched || isHovered || isSelected) && (
        <group>
          <primitive object={beaconRingObject} />
          {!isUncharted && (
            <mesh
              ref={beaconPinRef}
              position={[0, node.renderRadius * 1.28, 0]}
            >
              <octahedronGeometry
                args={[Math.min(0.2, Math.max(0.005, node.renderRadius * 0.1)), 0]}
              />
              <meshBasicMaterial
                color={isDraftOnly ? '#F59E0B' : '#FFFFFF'}
                toneMapped={false}
              />
            </mesh>
          )}
        </group>
      )}

      {/* Bilingual Astronomical Callout (upper-right screen-space offset + 45° hairline leader + 3D occlusion) */}
      {showLabel && (
        <Html
          position={[0, 0, 0]}
          zIndexRange={[10, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            ref={labelWrapperRef}
            className="pointer-events-none relative h-0 w-0"
          >
            {/* Delicate 45° hairline leader tick visible at far distances without touching the planet */}
            <div
              ref={labelStemRef}
              className={`pointer-events-none absolute left-0 top-0 h-px origin-left transition-colors duration-200 ${
                isHovered || isSelected
                  ? 'bg-gradient-to-r from-sky-300/35 via-slate-200/70 to-white/80'
                  : 'bg-gradient-to-r from-slate-400/15 via-slate-300/40 to-slate-200/55'
              }`}
              style={{
                width: '14px',
                transform: 'translate3d(5px, -5px, 0) rotate(-45deg)',
              }}
            />

            {/* Screen-space offset anchor keeping label strictly outside the projected sphere */}
            <div
              ref={labelAnchorRef}
              className="pointer-events-none absolute left-0 top-0"
              style={{
                transform: 'translate3d(16px, -16px, 0) translateY(-100%)',
              }}
            >
              <button
                ref={labelButtonRef}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  useCosmicStore.getState().selectBody(node.id);
                }}
                onMouseEnter={() => {
                  useCosmicStore.getState().setHoveredBody(node.id);
                }}
                onMouseLeave={() => {
                  if (useCosmicStore.getState().hoveredBodyId === node.id) {
                    useCosmicStore.getState().setHoveredBody(null);
                  }
                }}
                className={`pointer-events-auto flex cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-full border transition-all duration-200 ${
                  isHovered || isSelected
                    ? 'border-white/25 bg-[rgba(10,14,24,0.82)] px-2.5 py-0.5 opacity-100 shadow-lg backdrop-blur-md'
                    : 'border-transparent bg-transparent px-1 py-0.5 opacity-80 [text-shadow:0_1px_4px_rgba(4,6,13,0.95)] hover:border-white/20 hover:bg-[rgba(10,14,24,0.72)] hover:px-2 hover:opacity-100 hover:backdrop-blur-md'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isDraftOnly
                      ? 'bg-amber-400'
                      : isUncharted
                        ? 'bg-slate-500/80'
                        : 'bg-white/95'
                  }`}
                />
                <span className="font-mono text-[10px] tracking-[0.14em] text-white/90">
                  {node.nameEn}
                </span>
                <span className="text-[11px] font-light text-slate-300/90">
                  {node.nameZh}
                </span>
              </button>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

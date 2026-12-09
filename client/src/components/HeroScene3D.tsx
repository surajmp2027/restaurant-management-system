import { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import type * as THREE from 'three';

function IsometricFloorGridScene() {
  const rootRef = useRef<THREE.Group | null>(null);
  const beaconsRef = useRef<THREE.Group | null>(null);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    const t = state.clock.elapsedTime;
    if (rootRef.current) {
      rootRef.current.rotation.y += (0.55 + state.pointer.x * 0.22 - rootRef.current.rotation.y) * 0.04;
      rootRef.current.rotation.x += (0.48 - state.pointer.y * 0.14 - rootRef.current.rotation.x) * 0.04;
    }
    if (beaconsRef.current) {
      beaconsRef.current.children.forEach((child, i) => {
        child.position.y = 0.38 + Math.sin(t * 2 + i * 1.1) * 0.07;
        child.rotation.y += dt * 0.8;
      });
    }
  });

  const tables: Array<{ pos: [number, number, number]; color: string }> = [
    { pos: [-1.1, 0, -0.9], color: '#34d399' },
    { pos: [0.1, 0, -0.9], color: '#c59d5f' },
    { pos: [1.3, 0, -0.9], color: '#34d399' },
    { pos: [-1.1, 0, 0.3], color: '#c59d5f' },
    { pos: [0.1, 0, 0.3], color: '#34d399' },
    { pos: [1.3, 0, 0.3], color: '#fbbf24' },
  ];

  return (
    <group ref={rootRef} position={[2.1, -0.25, -0.4]} rotation={[0.48, 0.55, 0]}>
      {/* Architectural 3D Floor Plate */}
      <mesh position={[0.1, -0.14, -0.3]}>
        <boxGeometry args={[3.9, 0.08, 2.7]} />
        <meshStandardMaterial color="#10291f" metalness={0.35} roughness={0.55} transparent opacity={0.85} />
      </mesh>
      <gridHelper args={[4.2, 10, '#285d50', '#1a3d31']} position={[0.1, -0.09, -0.3]} />

      {/* Minimalist 3D Table Blocks */}
      {tables.map((t, idx) => (
        <group key={idx} position={t.pos}>
          <mesh position={[0, 0.08, 0]}>
            <boxGeometry args={[0.68, 0.12, 0.68]} />
            <meshStandardMaterial color="#1b4335" metalness={0.4} roughness={0.35} transparent opacity={0.9} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.08, 0.12, 0.14, 12]} />
            <meshStandardMaterial color="#c59d5f" metalness={0.7} roughness={0.25} />
          </mesh>
        </group>
      ))}

      {/* Floating Live Status Cubes above each table */}
      <group ref={beaconsRef}>
        {tables.map((t, idx) => (
          <mesh key={idx} position={[t.pos[0], 0.38, t.pos[2]]}>
            <octahedronGeometry args={[0.11, 0]} />
            <meshStandardMaterial color={t.color} emissive={t.color} emissiveIntensity={0.65} metalness={0.5} roughness={0.2} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export default function HeroScene3D() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden opacity-75">
      <Canvas camera={{ position: [0, 0.8, 5.4], fov: 42 }} dpr={[1, 1.5]} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={0.85} />
        <directionalLight position={[4, 6, 4]} intensity={1.4} color="#fef3c7" />
        <pointLight position={[-3, 3, 2]} intensity={1.0} color="#34d399" />
        <IsometricFloorGridScene />
      </Canvas>
    </div>
  );
}

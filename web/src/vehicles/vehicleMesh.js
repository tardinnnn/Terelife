import * as THREE from 'three';

// Carro low-poly parametrizado (tráfego da Fase 3). O carro do jogador continua em main.js.
export function buildCarMesh(color = 0x8a8d90) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x18222c, metalness: 0.3, roughness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.95 });
  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(1.78, 0.58, 4.3), paint, 0, 0.58, 0);
  add(new THREE.BoxGeometry(1.6, 0.52, 2.1), glass, 0, 1.08, 0.18);

  const tireGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 12);
  tireGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [x, z] of [[-0.85, -1.45], [0.85, -1.45], [-0.85, 1.45], [0.85, 1.45]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.33, z);
    const spinner = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, dark);
    tire.castShadow = true;
    spinner.add(tire);
    pivot.add(spinner);
    group.add(pivot);
    wheels.push({ pivot, spinner, front: z < 0 });
  }
  return { group, wheels };
}

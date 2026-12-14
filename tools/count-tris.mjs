#!/usr/bin/env node
// Conta triângulos de GLBs (índices/3 ou vértices/3 quando não-indexado).
// Uso: node tools/count-tris.mjs web/assets/blendkit/city-car/city-car.glb ...
import fs from 'node:fs';

function countGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error('não é GLB');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  let tris = 0;
  for (const mesh of json.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const mode = prim.mode ?? 4;
      if (mode !== 4) continue; // só TRIANGLES
      if (prim.indices !== undefined && json.accessors?.[prim.indices]) {
        tris += Math.floor(json.accessors[prim.indices].count / 3);
      } else if (prim.attributes?.POSITION !== undefined && json.accessors?.[prim.attributes.POSITION]) {
        tris += Math.floor(json.accessors[prim.attributes.POSITION].count / 3);
      }
    }
  }
  return tris;
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error('uso: node tools/count-tris.mjs <arquivo.glb> [...]');
  process.exit(1);
}
for (const file of files) {
  try {
    console.log(`${countGlb(file)}\t${file}`);
  } catch (error) {
    console.log(`ERR\t${file}\t${error.message}`);
  }
}

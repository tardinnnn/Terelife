// Worker de streaming: baixa o bloco .bin.gz, descompacta (DecompressionStream)
// e decodifica o formato binário (tools/build_chunks500.py) fora da thread principal.
function decodeBlock(buf) {
  const bytes = new Uint8Array(buf);
  const headerLen = new DataView(buf, 0, 4).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLen)));
  const base = 4 + headerLen;
  const secBuf = (name) => {
    const s = header.sections[name];
    return buf.slice(base + s.off, base + s.off + s.len);
  };
  const f32 = (name) => new Float32Array(secBuf(name));
  const u16 = (name) => new Uint16Array(secBuf(name));
  const u32 = (name) => new Uint32Array(secBuf(name));

  const roadCoords = f32('roadCoords');
  const roadIdx = u16('roadIdx');
  const roadSegs = [];
  for (let i = 0; i < roadIdx.length; i++) {
    roadSegs.push([roadIdx[i], roadCoords[i * 4], roadCoords[i * 4 + 1], roadCoords[i * 4 + 2], roadCoords[i * 4 + 3]]);
  }
  const wc = f32('waterCoords');
  const waterSegs = [];
  for (let i = 0; i < wc.length; i += 4) waterSegs.push([wc[i], wc[i + 1], wc[i + 2], wc[i + 3]]);

  const ringCoords = f32('bRingCoords');
  const ringStarts = u32('bRingStarts');
  const heights = f32('bHeights');
  const buildings = header.bIds.map((id, i) => {
    const ring = [];
    for (let p = ringStarts[i]; p < ringStarts[i + 1]; p++) ring.push([ringCoords[p * 2], ringCoords[p * 2 + 1]]);
    return { id, h: heights[i], ring };
  });

  const pc = f32('placeCoords');
  const places = header.placeMeta.map((m, i) => [pc[i * 2], pc[i * 2 + 1], m[0], m[1], m[2], m[3], m[4], m[5]]);
  const demTile = f32('dem');
  return { cx: header.cx, cz: header.cz, roadNames: header.roadNames, roadSegs, buildings, places, waterSegs, demTile };
}

async function decompress(buf) {
  if (typeof DecompressionStream === 'undefined') return buf;
  const ds = new DecompressionStream('gzip');
  return await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
}

self.onmessage = async (e) => {
  const { cx, cz, url } = e.data;
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('http ' + resp.status);
    const buf = await resp.arrayBuffer();
    const payload = await decompress(buf);
    const data = decodeBlock(payload);
    const transfer = data.demTile ? [data.demTile.buffer] : [];
    self.postMessage({ cx, cz, data }, transfer);
  } catch (err) {
    self.postMessage({ cx, cz, error: String((err && err.message) || err) });
  }
};

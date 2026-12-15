// Grafo viário dos blocos carregados (Fase 3): nós = extremos dos segmentos (grade 10 m).
// Edges respeitam mão única de *_link (a->b conforme o sentido original do OSM).

// chave numérica do nó (grade de 10 m): montar string por segmento no rebuild
// virava spike dirigindo — número é bem mais barato no Map.
export function nodeKeyOf(x, z) {
  return (Math.round(x / 10) + 10000) * 100000 + (Math.round(z / 10) + 10000);
}

export function buildRoadGraph(loadedChunks) {
  const nodes = new Map();
  const edges = [];
  const keyOf = nodeKeyOf;
  const nodeFor = (x, z) => {
    const k = keyOf(x, z);
    if (!nodes.has(k)) nodes.set(k, { key: k, x, z, segs: [] });
    return nodes.get(k);
  };
  for (const ch of loadedChunks.values()) {
    for (const seg of ch.segs) {
      const a = nodeFor(seg.ax, seg.az);
      const b = nodeFor(seg.bx, seg.bz);
      if (a === b) continue;
      const oneway = (seg.highway || '').includes('_link');
      const e = { a: a.key, b: b.key, seg, len: seg.len, oneway };
      edges.push(e);
      a.segs.push(e);
      if (!oneway) b.segs.push(e);
    }
  }
  return { nodes, edges };
}

export function nearestNode(graph, x, z) {
  let best = null,
    bestD = Infinity;
  for (const n of graph.nodes.values()) {
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

// A* curto. Retorna a lista de edges do caminho (em ordem) ou null.
export function shortestPath(graph, startKey, goalKey) {
  if (startKey === goalKey) return [];
  const goal = graph.nodes.get(goalKey);
  if (!goal) return null;
  const h = (k) => {
    const n = graph.nodes.get(k);
    return Math.hypot(n.x - goal.x, n.z - goal.z);
  };
  const cost = new Map([[startKey, 0]]);
  const came = new Map();
  const pq = [[h(startKey), startKey]];
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [, cur] = pq.shift();
    if (cur === goalKey) break;
    const cn = graph.nodes.get(cur);
    if (!cn) continue;
    for (const e of cn.segs) {
      const next = e.a === cur ? e.b : e.a;
      const nc = (cost.get(cur) ?? Infinity) + e.len;
      if (nc < (cost.get(next) ?? Infinity)) {
        cost.set(next, nc);
        came.set(next, { from: cur, edge: e });
        pq.push([nc + h(next), next]);
      }
    }
  }
  if (!came.has(goalKey)) return null;
  const path = [];
  let cur = goalKey;
  while (cur !== startKey) {
    const step = came.get(cur);
    if (!step) return null;
    path.unshift(step.edge);
    cur = step.from;
  }
  return path;
}

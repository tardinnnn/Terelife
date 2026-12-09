# Teresópolis Open World

Jogo de mundo aberto estilo GTA, 1:1, na cidade real de Teresópolis (RJ).
Construído por partes, com dados reais — malha viária, prédios e relevo da Serra dos Órgãos.

## Parte 1 — fundação de dados + protótipo dirigível ✅

### O que foi construído
- Pipeline de dados OSM (Python, só stdlib): baixa o recorte Centro/Alto/Várzea/Agriões
  da API oficial do OpenStreetMap em blocos, com checkpoint e fallback Overpass (mail.ru).
- GeoJSON limpo pro jogo (`data/processed/`): vias com nome/classe/mão/lanes/ref,
  prédios com altura estimada, POIs e água.
- Protótipo web (Three.js) **dirigível sobre a malha real**: carro com direção/freio de mão,
  minimapa desenhado das ruas reais, HUD com a rua atual pelo nome real. **Spawn no Mirante
  do Soberbo** (BR-116 km 92): câmera começa na borda do terraço olhando o vale como no
  vídeo de referência — queda de ~200 m pro vale de mata, paredão de pedra (Pedra do
  Elefante) à esquerda subindo ~245 m, crista descendo pra bruma à direita, guardrail,
  estátua da Imperatriz Teresa Cristina, placa e quiosques; ao acelerar, a câmera volta
  pra perseguição. Visual realista: céu físico (Sky) + HDRI do Poly Haven (CC0) como
  environment, FogExp2, EffectComposer com GTAO + bloom leve + OutputPass (`?sempos`
  desliga o pós), texturas PBR reais do Poly Haven (asfalto/concreto/grama com
  normal+roughness; marcações viárias sobre o asfalto), sombras e tone mapping ACES.
  fachadas com janelas, telhados), árvores de rua e mata, postes, carros estacionados,
  nuvens e a Serra dos Órgãos ao fundo.

### Números do recorte (conferidos)
- Município inteiro (bbox -22,75..-22,25 / -43,25..-42,70): 161.420 elementos OSM · 28.002 vias · **79.085 prédios** · 1.862 POIs nomeados
- Estabelecimentos: **25.626** unificados (OSM + Overture Places, dedupe nome+30 m, encaixe no prédio) — marcadores por categoria clicáveis no jogo (`tools/merge_places.py`, relatório em `reports/estabelecimentos.md`)
- Streaming: cidade em blocos binários de 500 m (`web/chunks500/`, gzip, gerados por `tools/build_chunks500.py` a partir dos GeoJSON processados); **Web Worker** descompacta/decodifica, raio detalhado de 1 km e simplificado até 3 km com descarte do restante; stats.js (FPS/MS/MEM) + contador FPS/blocos/MB na tela
- Bairros da lista oficial: **43/70** com ponto/etiqueta (39 OSM + GeoNames); os 27 restantes são microtopônimos sem registro em OSM/GeoNames (território coberto pelos dados; auditoria em `reports/bairros.md`)

Arquivos-chave: `reports/parte1.md` (relatório completo) e `reports/minimapa-centro.svg`.

### Como rodar o protótipo
```powershell
cd C:\Bruna\Terelife
py tools\fetch_osm.py       # só na primeira vez / pra atualizar os dados
py tools\process_osm.py
py -m http.server 8765 --directory web
```
Depois abra http://localhost:8765 — **WASD/setas** dirigir, **Espaço** freio de mão,
**C** câmera, **R** voltar ao spawn. (Requer internet: Three.js vem de CDN.)

### Limitações honestas desta parte
- Relevo real via DEM IBGE RJ25 (`tools/build_dem_ibge.py`, grade 15 m; fallback Copernicus em `tools/build_dem.py`): ruas drapeadas com perfil suavizado e corredor de corte/aterro no terreno (a estrada manda); anel externo 90 m até a Baía (`tools/build_dem_far.py`); perto do Mirante do Soberbo o perfil autoral do vídeo compõe com o DEM e há faixa de asfalto do terraço encostada na BR-116.
- Prédios esparsos (OSM incompleto em Teresópolis) e **sem colisão** ainda.
- Sem tráfego/pedestres/missões — são partes seguintes.

## Roadmap por partes

- [x] **Parte 1** — Dados OSM reais + protótipo web dirigível
- [x] **Parte 2** — Relevo real: **MDE RJ25 do IBGE** (20 m, SIRGAS2000/UTM 23S, via `tools/build_dem_ibge.py` → grade 15 m; fallback Copernicus), ruas drapeadas com perfil suavizado, corredor cut & fill, terreno assentado em `terrainHeight`
- [ ] **Parte 3** — Densidade urbana: footprints externos (Overture/Microsoft) + landmarks modelados
- [ ] **Parte 4** — Unreal Engine 5: projeto definitivo, Cesium + validação dos Photorealistic 3D Tiles do Google (ver `docs/UE5_SETUP.md`)
- [ ] **Parte 5** — Vida urbana: tráfego no grafo viário, pedestres, ciclo dia/noite e chuva de serra
- [ ] **Parte 6** — Gameplay GTA: entrar/sair do carro a pé, missões (entregas/táxi), economia, save

## Estrutura
```
tools/          scripts Python (fetch + processamento OSM)
data/raw/       bruto baixado do OSM (tiles + merged)
data/processed/ GeoJSON final: roads / buildings / pois / water
web/            protótipo Parte 1 (Three.js): index.html, main.js, data/*_core.geojson
reports/        relatório de dados + minimapa SVG
docs/           guias (UE5/Cesium/Google)
```

Crédito dos dados: © OpenStreetMap contributors (ODbL) · IBGE (malhas) quando usado.

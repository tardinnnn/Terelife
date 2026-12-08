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
  minimapa desenhado das ruas reais, HUD com a rua atual pelo nome real. Spawn na Av. Lúcio
  Meira x Rua Duque de Caxias (Centro). Visual v2: texturas procedurais (asfalto sinalizado,
  calçadas, fachadas com janelas, telhados), árvores de rua e mata, postes, carros
  estacionados, nuvens e a Serra dos Órgãos ao fundo.

### Números do recorte (conferidos)
- 105.173 elementos OSM · 3.245 vias · **890,7 km** de ruas/estradas · 471 POIs nomeados
- Prédios no OSM: só **951** no recorte inteiro (cobertura esparsa — ver roadmap)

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
- Terreno **plano**: o relevo da serra é a Parte 2 (DEM).
- Prédios esparsos (OSM incompleto em Teresópolis) e **sem colisão** ainda.
- Sem tráfego/pedestres/missões — são partes seguintes.

## Roadmap por partes

- [x] **Parte 1** — Dados OSM reais + protótipo web dirigível
- [ ] **Parte 2** — Relevo real: DEM (Copernicus/SRTM) da Serra dos Órgãos, estradas conformadas à encosta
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

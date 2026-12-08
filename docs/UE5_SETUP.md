# Parte 4 (pendente) — Unreal Engine 5 + Cesium + Google 3D Tiles

Status: **não executado** — esta máquina não tem Unreal Engine instalado
(verificado em `C:\Program Files\Epic Games`: inexistente) e não há chave
Google Cloud configurada. Este guia é o passo a passo pra quando entrar.

## Objetivo da parte
Validar a aparência real de Teresópolis (Photorealistic 3D Tiles do Google
streaming via Cesium) e preparar o projeto definitivo do jogo. Os tiles do
Google **não** podem ser baixados nem embutidos offline no jogo distribuído
(cache/extração/offline são proibidos pela política da Map Tiles API) — eles
servem pra referência/validação visual durante o desenvolvimento. A cidade
final usa os assets reconstruídos do nosso pipeline OSM/DEM.

## Passo a passo
1. Instalar Unreal Engine 5.x pela Epic Games Launcher (Windows).
2. Instalar o plugin **Cesium for Unreal** (Fab/Marketplace), versão 1.12+.
3. Criar projeto novo (Games, Blueprint) e habilitar: Nanite, Lumen,
   World Partition, Chaos Vehicles.
4. No Google Cloud Console: projeto com billing, ativar **Map Tiles API**,
   criar API key restrita.
5. No editor: Window → Cesium → adicionar "Google Photorealistic 3D Tiles"
   (via Cesium ion ou por URL `tile.googleapis.com/v1/3dtiles/root.json?key=...`),
   **Show Credits On Screen** ligado (obrigatório).
6. Georreferenciar: `CesiumGeoreference` com origem em Teresópolis
   (lat ≈ -22.4115, lon ≈ -42.9670), conferir Centro/Alto/Várzea e a
   subida da BR-116 / RJ-116.
7. Importar nossa malha (`data/processed/roads.geojson` / `buildings.geojson`)
   via PCG/Blueprint pra fatiar colisão e tráfego sobre a cidade real.

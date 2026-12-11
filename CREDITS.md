# Créditos

## Microsoft Rocketbox Avatar Library

Os avatares, o cão e as animações em `web/assets/rocketbox/` são da
**Microsoft Rocketbox Avatar Library**
(https://github.com/microsoft/Microsoft-Rocketbox), distribuída sob a
**Licença MIT** (texto abaixo). Conversão/baixa: `tools/rocketbox_fetch.py`;
conversão offline FBX→GLB: `tools/rocketbox_to_glb.py`.

Copyright (c) Microsoft Corporation.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## BlenderKit (props)

Props em `web/assets/blendkit/` — **Cafe Chair**, **Apt Cafe Table - Round**,
**Street lamp**, **Vulcar Hachura** (carro), **Lowpoly tree**, **Park bench**,
**Trash Bin**, **Bicycle rack with 4 slots**, **Pink city bicycle** (CC0),
**Traffic Light**, **Stylized Street Food Cart** e **German Shepard Dog
(rigged, hair)** (o Caramelo, em `web/assets/blendkit/caramelo-dog/`), da biblioteca
[BlenderKit](https://www.blendkit.com) (licença royalty-free dos assets,
exceto a bicicleta CC0), baixados via API/sessão logada com
`tools/blenderkit_fetch.py` e carregados com Draco em
`web/src/world/blendkitProps.js`.

## Demais assets

- Texturas PBR procedurais-baixadas (asfalto/concreto/grama) e HDRI:
  Poly Haven (CC0), em `web/textures/`.
- three.js (MIT) e Rapier (Apache-2.0) via CDN.
- Dados geográficos: OpenStreetMap/ODbL, Overture Maps, IBGE (DEM),
  background inicial.

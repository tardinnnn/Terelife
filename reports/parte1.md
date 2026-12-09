# Teresópolis Open World — Relatório Parte 1 (dados OSM)

- Elementos brutos do Overpass: 161420
- Vias: 28002 (9252.4 km no recorte)
- Vias nomeadas (nome ou ref): 12903 (46%)
- Prédios: 79085
- POIs nomeados: 1862
- Água (rios/lagos): 1096

## Classes de via

- `residential`: 15989
- `service`: 3826
- `unclassified`: 2148
- `tertiary`: 1096
- `path`: 926
- `footway`: 857
- `secondary`: 549
- `track`: 447
- `primary`: 429
- `motorway`: 411
- `living_street`: 345
- `motorway_link`: 263
- `trunk`: 220
- `steps`: 165
- `primary_link`: 60
- `secondary_link`: 49
- `construction`: 49
- `tertiary_link`: 42
- `trunk_link`: 38
- `pedestrian`: 33
- `cycleway`: 21
- `proposed`: 13
- `raceway`: 12
- `bridleway`: 10
- `services`: 4

## Ruas mais longas no recorte (nome/ref × km)

- Rodovia Washington Luiz: 116.4 km
- Rodovia Santos Dumont: 115.8 km
- Arco Rodoviário Engenheiro Leonel de Moura Brizola: 66.5 km
- Estrada do Comperj: 62.9 km
- Estrada União e Indústria: 40.3 km
- Rodovia Engenheiro Fernando Mac Dowell: 35.6 km
- RJ-130: 33.5 km
- Estrada Philúvio Cerqueira Rodrigues: 30.0 km
- Rodovia Presidente João Goulart: 27.9 km
- Rodovia Governador Mário Covas: 27.3 km
- Rua B: 24.5 km
- Rua A: 22.8 km
- Rua C: 18.0 km
- Avenida Automóvel Clube: 17.3 km
- RJ-123: 16.6 km

## Limitações conhecidas desta parte

- Cobertura de prédios do OSM em Teresópolis é esparsa: só 951 ways `building` no recorte inteiro (conferido no raw; apenas 1 em relação). Complemento com footprints externos (Overture/Microsoft) é uma parte própria.
- Altura sem tag usa estimativa por pavimentos (3,1 m/pavimento).
- Sem elevação ainda: relevo da serra é a Parte 2 (DEM).
- Crédito obrigatório: © OpenStreetMap contributors (ODbL).

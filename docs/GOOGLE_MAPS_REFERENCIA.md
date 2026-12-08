# Referência visual — Google Maps (Teresópolis)

Levantamento feito no Google Maps em 08/12/2026 (mapa do Centro, busca de
restaurantes/lojas e ficha da Feirinha do Alto). Uso: referência de conferência
para modelar ruas/lojas/landmarks — não são tiles nem dados redistribuíveis do Google.

## Centro — espinha dorsal

- **Av. Lúcio Meira** corre em diagonal NE–SW **colada no Rio Paquequer** (o rio
  passa logo a leste da avenida e atravessa todo o Centro). No nosso protótipo o
  rio precisa virar faixa de água visível e contínua ao longo da avenida.
- **Praça Olímpica** e **Teresópolis Shopping Center** ficam no trecho norte da
  Lúcio Meira; **Praça Olimpo** e **Sesc Teresópolis** logo acima/norte; **Shopping Várzea** no topo do recorte.
- **O Amigão** (loja) no trecho sudoeste da avenida. **Colégio Estadual Edmundo…** (nome truncado no mapa) do lado oeste.
- Travessas importantes: **Av. Delfim Moreira** (sai da Lúcio Meira rumo SE),
  **Tv. Adão Lúcio da Silva**, **R. Monte Líbano**, **Praça Baltazar de Silveira**,
  **R. Padre Tintório**, **R. Francisco Sá**, **R. Durval Fonseca**, **R. Djalma Monteiro**,
  **R. Alcino Silva**, **R. Manoel José Lebrão**, **R. Nossa Sra. da Paz**,
  **R. Pref. Sebastião Teixeira**, **R. Heitor de Moura Estevão**, **R. Edmundo Bitencourt**.
- Landmark central: **Basílica de Santa Teresa** (perto da Praça Baltazar).

## Lojas e serviços vistos no Centro

Teresópolis Shopping Center · Shopping Várzea · New Fashion Shopping Center ·
Sesc Teresópolis · O Amigão · Padaria Império · Terê Pão Teresópolis ·
Varietá Grill · Mercadinho dos Pinheiros · Supermercado Rio Sul ·
Clínica AVVA – Medicina Exclusiva · Neo Fitness Center · Academia Dolphin ·
Escola George March · Casa das Teclas – Assistência Técnica

## Restaurantes (endereços da busca do Maps)

- **Taberna Alpina** — R. Duque de Caxias, 131 (comida alemã, arquitetura de madeira) ← fica na rua do nosso spawn atual
- **Osvaldo e Luci – Gastronomia a Quilo** — R. Duque de Caxias, 97 *(já existe nos nossos POIs do OSM — conferido)*
- **Papos de Anjo** — Av. Delfim Moreira, 670 (self-service)
- **Cena Risotteria** — Rua Heitor de Moura Estevão, 468
- **Tasca da Manjerona** — R. Edmundo Bitencourt, 101 (3º andar)
- Também no mapa: Mad Vagão – Beer & Food (carne/pizza/cerveja em vagão),
  Doceria da Raposa, Escondidinho da Tijuca

## Alto / Feirinha

- **Feirinha do Alto** — área de recreação no Alto (CEP 25961-025, plus code
  H24C+R8 de Teresópolis); abre sábado às 8h; foto principal mostra a **ponte vermelha** característica.
- **Vila St. Gallen – Cultura Cervejeira**, Mad Garden, Hana Sushi (delivery), onafá cozinha desterrada.
- O rio Paquequer faz a curva sul do bairro e corre pela **R. Josefa Jorge Copelo**
  e pela **R. Augusto do Amaral Peixoto** (rua de beira-rio).
- Ruas: Av. Alberto Torres, R. Ernesto Silveira, R. Ivaí, R. Mello Franco,
  R. João Batista Vaz, R. Tietê, R. Alfredo Rebelo Filho, R. Tibagi, R. Irati,
  R. Iguape, R. Beira Linha, R. Paraná.

## O que isso muda no jogo

1. **Densidade**: no Google, os quarteirões do Centro são fechados de lotes pequenos
   dos dois lados da Lúcio Meira. No nosso OSM são só 951 prédios no recorte inteiro —
   daí os “terrenos vazios” do protótipo. Resolver na Parte 3 com footprints externos.
2. **Rio Paquequer** é elemento de leitura da cidade inteira (Centro e Alto): alargar/
   dar destaque à faixa de água e à rua de beira-rio.
3. **Landmarks prioritários pra modelar** (Parte 3): Teresópolis Shopping Center + Praça
   Olímpica, Basílica de Santa Teresa, Taberna Alpina (fachada de madeira na Duque de
   Caxias), ponte vermelha da Feirinha do Alto, Sesc, O Amigão.
4. A maioria das lojas acima **não** está nos nossos POIs do OSM (471 no recorte):
   nomes/endereços conferidos aqui viram a lista de conferência manual da Parte 3.

# Teresópolis Open World — Documento de Design (GDD)

Fonte única da verdade do jogo. Toda implementação segue este documento.
Ao terminar cada fase, atualizar a seção **9. Estado atual**.

## 1. Identidade

- **Gênero:** sandbox de mundo aberto com comédia absurda + simulador de vida urbana + modo online social.
- **Cenário:** réplica de Teresópolis/RJ (relevo IBGE RJ25, ruas e prédios OSM/Open Buildings, estabelecimentos Overture/OSM, bairros do Vai de Ônibus).
- **Tom:** humor brasileiro de cidade do interior, caótico — mas **semi-realista estilo Second Life** (§4.13): personagens com proporção humana normal; o absurdo está nas situações (tias dando bolsada, prefeito acenando sem parar, Zé Profeta, emotes exagerados), não no desenho. Violência arcade e cômica: **sem sangue, sem armas de fogo**; nocaute = personagem tonto com estrelinhas, levanta e sai resmungando.
- **Referências:** GTA (mundo aberto, perseguição), Bully (luta e humor), The Sims (casa e relacionamentos).

### 1.1 Regras de conteúdo (obrigatórias)

- Personagens políticos são **fictícios**. O “Prefeito” é o **Prefeito Acenildo Sorriso**: nome, rosto e partido inventados, sem semelhança com nenhum prefeito real. O prédio pode ser o Paço Municipal real, mas a pessoa não.
- NPCs fixos são **inventados** — nenhum baseado em pessoa real identificável da cidade.
- Marcas reais: nomes genéricos ou paródias nos letreiros. Logos reais só com autorização.
- O cachorro **Caramelo nunca sofre dano**: morde barra de calça e late; não apanha.
- Online: relacionamentos entre jogadores só para contas **18+ verificadas**, com opt-in, bloqueio, denúncia e sem conteúdo sexual. Chat de voz/texto com moderação.

## 2. Modos de jogo

| Modo | Descrição |
|---|---|
| **Meu Mundo** (solo/instância privada) | História, missões, casa, carros, relacionamentos com NPCs. Pode convidar amigos para a instância. |
| **Tá Todo Mundo Louco** (multiplayer aberto) | Servidor compartilhado (~32 por instância), voz por proximidade, chat, troca de itens, eventos e missões competitivas. |

O solo funciona **100% offline** (salvamento local). O online é a última fase.

## 3. Loops principais

1. Explorar a cidade real → eventos, NPCs e missões.
2. Ganhar dinheiro com subempregos absurdos e missões.
3. Gastar em roupas, veículos, casa e acessórios do Caramelo.
4. Causar e fugir: caos → procurado → perseguição → prisão → fuga com o Seu Tião.
5. Socializar: afinidade com NPCs (e online, com jogadores).

## 4. Sistemas

### 4.1 Personagem do jogador
Andar, correr (stamina), pular, agachar, interagir (**E**), entrar/sair de veículos (**F**).
Câmera social em 3ª pessoa próxima a pé com **visão traseira** (colada atrás do heading, como atrás do carro; arrastar desvia e ela volta; zoom na rodinha, **P** modo foto sem HUD, **T** selfie); dentro do veículo, a câmera de veículo atual. **Movimento a pé estilo carro** (`updatePlayerDrive`, espelho do `stepCar`): **W** acelera com taper, **S** freia/ré, **A/D** esterçam (suavizado, máx. cai com a velocidade), **Shift** teto maior; com alvo travado (**Tab**) volta o strafe de combate relativo à câmera.
Aparência customizável estilo Second Life (**O** abre o painel): altura, compleição, tom de pele, estilo/cor de cabelo, camisa, calça e sapato — slots salvos no SAVE. **Escolha de personagem Rocketbox** na área de seleção (**N**, abre sozinha na primeira vez): grade de avatares com prévia 3D girando, confirmação salva no SAVE.
Atributos: vida, stamina, dinheiro, reputação por tribo (EMOs, idosos, motoboys, feirantes).

### 4.2 Combate arcade (estilo Bully)
Soco fraco, soco forte (segurar), chute, empurrão, agarrar e jogar, esquiva (rolar).
Stamina: golpes fortes/esquiva gastam, regenera rápido fora do combate. Bloqueio (botão direito), quebrável por agarrão.
Especiais cômicos: **Chinelada Voadora, Bolsada da Tia, Abraço de Urso, Pastelada** (pastel que deixa o alvo tonto).
Armas improvisadas não letais (pá de pedreiro, bengala, guarda-chuva, baguete); quebram após N usos.
Nocaute: ~5 s tonto com estrelinhas, foge ou chama a guarda.
Lock-on suave no mais próximo; máx. 4 atacando ao mesmo tempo (os outros “rodeiam”).

### 4.3 Caramelo (companheiro)
Segue com pathfinding; entra no banco do carona; espera na porta de prédios.
Comandos: **Farejar** (itens ocultos em 50 m), **Distrair** (NPC olha pro cachorro por 6 s), **Ficar/Seguir**, **Latir** (alerta de guarda chegando).
Inventário próprio (coleiras, bandanas, chapéus); afinidade sobe com petiscos e missões.
Nunca morre nem sofre dano; se ficar longe, teleporta discretamente pra perto.

### 4.4 Procurado, perseguição e prisão (“Fuga Relâmpago”)
Gatilhos: nocautear na rua, atropelar pedestre, sabotar prefeitura, obra irregular. Sirene + ícone (1–5 apitos).
Guarda Municipal a pé e em viaturas; nível alto adiciona barreiras.
Veículo de fuga instantâneo (moto de entrega, carro popular velho com a chave, bicicleta) surge na esquina mais próxima.
Dano do veículo por buracos/postes/carrinhos/pedestres; peças voam. Quebrou ou capotou → cerca e prende.
Despistar: sair do campo de visão, becos/atalhos, trocar de roupa em brechó.
**Prisão:** cela ao lado do **Seu Tião** (preso há 30 anos porque gosta da comida). Minigame de fuga sorteado:
serrar a grade com colher no bolo (QTE de ritmo), distrair o carcereiro no dominó, ou rastejar pelo duto (labirinto curto).
Sai e o Caramelo espera na porta dos fundos com a mochila. Penalidade: −10% do dinheiro em espécie.

### 4.5 NPC fixo: Zé Profeta
Vaga pelo Centro/praça com roupas sobrepostas e placa de papelão com frase do dia
(ex.: “O FIM ESTÁ PRÓXIMO… MAS O PASTEL TÁ QUENTE”). Profecias: 50% nonsense, 50% dicas reais
geradas do estado do mundo (dinheiro escondido, atalho, evento ativo).
Imune ao combate: pirueta, riso e fuga gritando “EU SABIA QUE VOCÊ IA FAZER ISSO!”.
Nunca piada sobre doença mental — excêntrico e querido.

### 4.6 Missões (data-driven)
Cada missão é um JSON em `missions/`: id, titulo, gancho, requisitos, etapas[], falhas[], recompensas, desbloqueia[].
Etapas: `ir_ate, falar_com, coletar, capturar, derrotar, escoltar, dirigir_rota, fugir, sobreviver, minigame, usar_emote, vestir, entrar_veiculo, esperar`.
Diálogos em `dialogs/*.json`. HUD: objetivo, marcador no minimapa e no mundo, cronômetro quando houver. Checkpoint por etapa.

### 4.7 Eventos dinâmicos
Sorteados a cada 2–4 min num raio de 300–800 m, marcador “!” no minimapa:
briga de galo robô no beco; carrinho de supermercado ladeira abaixo; vigilância sanitária no carrinho de pastel;
tia fofoqueira bloqueando a calçada; assalto a pedestre (ajudar rende reputação).

### 4.8 Subempregos
Catador de pombos (Seu Zé do Pastel) · Motoboy de encomendas suspeitas (desviar de tias) ·
Estátua viva (minijogo de não rir/não se mexer) · Motorista de ônibus Linha 666 (§4.9).

### 4.9 Ônibus — “Linha 666 Expresso Buraco Fundo”
Rotas reais do Vai de Ônibus (pontos de parada no mapa). Câmera interna com retrovisor tremendo,
terço pendurado e rádio. Passageiros sobem/descem; barra de paciência coletiva
(− buracos e freada forte, + chegar no horário). Pedestres fora da faixa na frente do ônibus.
Freio de mão no meio da avenida e sair do banco pra resolver briga no corredor.

### 4.10 Vida realista
Moradia (quitinete → casa → apartamento, móveis, visitas) · Veículos (bicicleta, moto,
populares, esportivos; combustível e oficina: cor, rodas, rebaixar, som) ·
Roupas/lojas e brechós (kits de tribo) ·
Emotes (“olhar pro chão ouvindo rock triste”, acenar, sentar no meio-fio) ·
Relacionamentos por afinidade (jogadores: só online 18+) ·
Economia (salário de bicos, recompensas, gastos com comida/gasolina/aluguel semanal).

### 4.11 Tráfego e pedestres
Pedestres nas calçadas do OSM, cruzando na faixa (e às vezes fora). IA de carros nas vias
principais seguindo o grafo, semáforos simples. Densidade por bairro/horário. Instanciado + LOD, respeitando o streaming.

### 4.12 Ciclo dia/noite e clima
Relógio (1 dia = 48 min). Neblina da serra de manhã, chuva ocasional. Lojas abrem/fecham; mais guardas à noite no Centro.

### 4.13 Direção de arte — semi-realista estilo Second Life
Referência visual: **Second Life** — simulador social semi-realista. Combina com o modo online “Tá Todo Mundo Louco”: é o visual clássico de socialização, print e selfie na Feirinha.
- **Avatares personalizáveis são o coração do estilo.** Base: corpo humano do **MakeHuman/MPFB2** (plugin do Blender) exportado em **.glb com morph targets** (altura, peso, nariz, olhos, boca), que o three.js lê nativamente. Cabelos e roupas são malhas separadas em camadas por slot (cabeça, tronco, pernas, pés). Animações (andar, correr, sentar, acenar, dançar, brigar) do **Mixamo** (grátis), convertidas p/ .glb no Blender.
- **Lojas com cara de loja de verdade:** foto de fachada retificada virando textura do prédio (pipeline de fotos já combinado) + **interior falso** (interior mapping) nas vitrines — profundidade sem modelar o interior.
- **Iluminação realista, já a do jogo:** PBR, céu HDRI, sombras suaves. **Sem contorno preto, sem cel shading.**
- **Câmera social:** 3ª pessoa próxima + câmera livre p/ foto/selfie (os jogadores vão querer print na Feirinha do Alto).
- **HUD discreto e semitransparente**, no lugar dos “adesivos” do protótipo inicial.
- **Base adotada: Microsoft Rocketbox (MIT)** — 115 avatares riggados Bip01 + 417 animações, sem precisar do Blender pra jogar: o web carrega o FBX direto (`web/src/player/rocketbox.js`, handler TGA→JPG/PNG convertido, escala cm→m, armas removidas) e mistura clipes idle/walk/run por `AnimationMixer` (raiz sem deslocamento). O plano MakeHuman/Mixamo fica como alternativa de longo prazo; o pipeline FBX→GLB offline está em `tools/rocketbox_to_glb.py` (Blender background, §3 do ROCKETBOX_NPCS.md). Detalhes e catálogo de elenco: `ROCKETBOX_NPCS.md` (raiz).

## 5. Elenco de NPCs fixos

| NPC | Papel |
|---|---|
| Caramelo | Companheiro (nome escolhido pelo jogador) |
| Seu Zé do Pastel | Feirante, primeiro patrão, ideias absurdas |
| Seu Tião | Velho da cela, mentor das fugas |
| Zé Profeta | Profeta do Centro, dá dicas |
| Prefeito Acenildo Sorriso | Fictício. Na sacada acenando sem parar, sorriso congelado |
| Fiscal Rogério | Fiscal da prefeitura; persegue obra irregular e o Caramelo |
| Galera EMO da praça | Líder “Lúcifer da Silva” (nome de cena); tribo desbloqueável |
| As Tias do Pombo | Alimentam pombos e dão bolsada |
| Dona Neide | Passageira idosa recorrente do ônibus; reclama do ar-condicionado |

## 6. Missões

**Ato 1 — Chegada**
- **M01 “O Sócio de Quatro Patas”** (tutorial): correr atrás do Caramelo que fugiu do Fiscal Rogério com uma linguiça → despistar (procurado nv.1) → dividir o último salgado → dar nome ao cachorro. Recompensa: Caramelo companheiro fixo.
- **M02 “Carne de Primeira?”** (furtividade + Distrair): capturar 6 pombos na praça sem as Tias do Pombo verem (elas perseguem de bolsada). Recompensa: primeiro salário + item Pastel Misterioso (vida + efeito aleatório).
- **M03 “Não É Uma Fase, Mãe!”**: comprar o kit EMO no brechó, aprender o emote, passar no teste de autenticidade. Recompensa: loja clandestina de veículos usados + missões da galera da praça.

**Ato 2 — Trabalho e caos**
- **M04 “Linha 666 — Expresso Buraco Fundo”**: rota completa no horário, desviar de crateras, frear pra pedestres; no fim, passageiro que não desce → luta no corredor. Recompensa: emprego repetível de motorista.
- **M05 “Fuga em Câmera Lenta (Literalmente)”**: encomenda na prefeitura vira emboscada → fugir no carro velho batendo ≤3 vezes. Se preso, continua na cela e o Seu Tião ensina a fuga pelo esgoto. Recompensa: atalhos secretos nos becos.
- **M06 “Assento Preferencial é Zona de Guerra”**: freio de mão no meio da rota → separar/nocautear baderneiros antes que quebrem o para-brisa. Recompensa: grana + reputação com idosos.
- **M07 “As Profecias do Zé Profeta”**: seguir o Zé pelo Centro protegendo-o de seguranças → baú na praça. Recompensa: maleta (primeira casa/carro melhor) + tesouros no minimapa.
- **M08 “Operação Tapa-Buraco (Com Pastel Velho)”**: tapar 10 buracos com massa vencida fugindo dos fiscais (ou lutando de pá). Recompensa: grana + buracos tapados permanentes.

**Ato 3 — O Prefeito Acenildo**
- **M09 “O Tchauzinho de Ouro”**: sabotar a aparição pública trocando o áudio do discurso por reclamações e barulhos de suspensão. Recompensa: reputação alta; desbloqueia M10.
- **M10 “O Resgate do Seu Tião”**: deixar-se prender de propósito → carregar o Seu Tião até o baile da terceira idade sem ser pego. Recompensa: Passe Livre VIP (celas destrancadas, fuga de 5 s).
- **M11 “Comício na Praça e Chuva de Ovos”**: levar multidão de ônibus, proteger dos seguranças enquanto idosos atiram ovos/bengalas até o prefeito fugir acenando. Recompensa: grana + desbloqueia o final.
- **M12 “O Grande Assalto ao Cofre de Buracos”** (final): cofre da verba do asfalto atrás do quadro do prefeito → maior perseguição da cidade (barreiras, buracos, pedestres; procurado nv.5). Final: dinheiro devolvido, ruas asfaltadas da noite pro dia, prefeito acenando. Recompensa: muito dinheiro + modo livre com cidade asfaltada (opcional).

## 7. Arquitetura técnica

Manter a base atual: **three.js puro (ES modules) + streaming de blocos de 500 m + Web Worker**. Não migrar pra React Three Fiber nem Godot.

### 7.1 Estrutura de pastas (alvo)

```
/src
  main.js            (bootstrap, loop, estados de jogo)
  core/              (events.js, input.js, time.js, save.js, rng.js)
  world/             (terrain.js, chunks.js, roads.js, buildings.js, places.js, traffic.js, pedestrians.js)
  player/            (player.js, camera.js, appearance.js, inventory.js)
  vehicles/          (vehicle.js, damage.js, bus.js, spawnEscape.js)
  combat/            (combat.js, moves.js, weapons.js)
  npc/               (npc.js, ai.js, caramelo.js, zeProfeta.js, tiao.js)
  wanted/            (wanted.js, police.js, prison.js, minigames/)
  missions/          (missionSystem.js, steps/, dialogs.js)
  events/            (dynamicEvents.js)
  life/              (economy.js, housing.js, shops.js, relationships.js, emotes.js)
  ui/                (hud.js, minimap.js, dialogUI.js, menus.js)
  net/                 (só na Fase 9)
/data/missions/*.json
/data/dialogs/*.json
/data/items.json, vehicles.json, clothes.json, npcs.json
/tools/              (pipeline Python dos blocos, já existente)
```

Implementação atual mora em `web/` (main.js monolítico + `web/src/core/`). A migração pra essa árvore é gradual, fase a fase, sem quebrar o que roda.

### 7.2 Padrões

- Barramento de eventos (`events.emit('player:knockout', {...})`) ligando sistemas sem dependência direta.
- Máquina de estados: `explorando | missao | prisao | dialogo | menu | onibus`.
- Física: começa com a de veículo atual; para personagens e colisão com prédios, **Rapier (WASM)** com colisores só nos blocos carregados.
- Personagens: **Microsoft Rocketbox (MIT)** em runtime FBX (`web/src/player/rocketbox.js`): esqueleto Bip01 único, clipes idle/walk/run do próprio repo via `AnimationMixer` (crossfade por velocidade; raiz sem root-motion); seleção classificada por gênero do clipe. Conversão offline FBX→GLB (lowpoly/midpoly, sem armas, <3 MB) em `tools/rocketbox_to_glb.py`. Sem asset carregado, vale o procedural proporcionado de `player.js` (personalização por slots continua). Fachadas: foto retificada como textura + interior falso na vitrine (`web/src/world/storefront.js`).
- Salvamento: localStorage/IndexedDB no solo; JSON versionado.
- Desempenho: meta **60 FPS e < 400 MB** em PC comum. Pedestres/carros/árvores instanciados; IA só nos blocos próximos.

### 7.3 Online (Fase 9)
Node.js + Colyseus (salas por instância) · contas/persistência no Supabase (players, inventory, vehicles, houses, relationships, reports, blocks) ·
voz por proximidade via WebRTC (LiveKit/PeerJS) com áudio espacial ·
moderação (filtro, denúncia, bloqueio, silenciar, logs; relacionamentos e voz só 18+) · LGPD (termos, privacidade, exclusão de conta).

## 8. Fases de implementação

| Fase | Entrega |
|---|---|
| 0 | Modularizar main.js, barramento de eventos, máquina de estados, salvamento |
| 1 | Personagem a pé, câmera 3ª pessoa, entrar/sair de veículos, Rapier |
| 2 | Combate arcade + NPCs genéricos com IA básica |
| 3 | Pedestres e tráfego + Caramelo |
| 4 | Procurado, guarda municipal, veículo de fuga, dano, prisão + Seu Tião + 3 minigames |
| 5 | Sistema de missões data-driven, diálogos, HUD de objetivos, eventos dinâmicos, Zé Profeta |
| 6 | Missões M01–M03 (Ato 1) |
| 7 | Economia, lojas, roupas, emotes, veículos à venda, oficina, moradia |
| 8 | Ônibus + Missões M04–M12 (Atos 2 e 3) |
| 9 | Online: contas, multiplayer, chats, relacionamentos 18+, moderação |

Cada fase termina com: jogo rodando sem erros no console, FPS medido, e esta seção atualizada.

## 9. Estado atual

- **Base jogável (pré-GDD):** mundo real de Teresópolis em three.js — DEM IBGE 15 m + anel 90 m até a Baía, ruas drapeadas com corredor cut & fill, 79 mil prédios (detalhados no centro, instanciados no resto), 25.626 estabelecimentos clicáveis (OSM+Overture), 43/70 bairros com ponto/etiqueta, **streaming de blocos binários 500 m via Web Worker** (1 km detalhado / 3 km simplificado), **spawn fixo no Mirante do Soberbo**.
- **Fase 0 (fundação):** `web/src/core/` com `events.js` (barramento), `state.js` (máquina de estados), `save.js` (localStorage versionado; posição **não** é salva — nascimento é sempre no Mirante), `time.js` (relógio do mundo, 1 dia = 48 min, no HUD) e `rng.js` (seed determinístico), fiados no `main.js` (eventos `chunk:loaded/unloaded`, `player:spawn`, `state:change`; save periódico + no fechar). Falta modularizar o restante do `main.js` (terrain/chunks/roads/places ainda monolíticos).
- **Fase 1 (concluída):** personagem a pé em `web/src/player/player.js` (placeholder low-poly por primitivas, slots de aparência do SAVE): andar/correr com stamina, pular, agachar (**C**), câmera orbital em 3ª pessoa por arrasto, **F** entrar/sair do veículo, **E** interagir (carro ou estabelecimento próximo). **Rapier (compat) integrado:** `KinematicCharacterController` com cápsula do jogador, colisores cuboid de prédio nos blocos detalhados (≤1 km, removidos no descarregamento) e corpo cinemático do carro; fallback cinemático sobre `terrainHeight` se o Rapier falhar.
- **FPS:** na aba semi-oculta do app do agente o rAF é estrangulado (stats.js ~14–23, não representativo); medir em tela cheia no navegador do usuário. Heap JS ~40–100 MB (meta <400 MB ✓). Streaming: raio detalhado 1 km / simplificado 3 km com descarte, GTAO em meia resolução, sombras a 160 m.
- **Minimapa:** PNG único do município (hillshade + ruas) gerado no pipeline — resolvido.
- **Paredão no morro:** malha manual do Mirante removida; faces íngremes restantes são do próprio DEM IBGE em encosta extrema (anomalia de sombra conhecida da fonte).
- **Fase 2 (concluída):** combate arcade (`web/src/combat/combat.js` — soco fraco/forte, chute **K**, bloqueio, esquiva **L**, **lock-on por Tab** com snap de mira, especiais **1–4**: Pastelada (projétil que tonta), Chinelada Voadora (dash+acertada), Bolsada da Tia (AoE), Abraço de Urso (agarrar e arremessar), **armas improvisadas** na mão com bônus e durabilidade — baguete inicial, outras caem de NPCs nocauteados, **V** cicla) + NPCs genéricos (`web/src/npc/npc.js` — até 14 perto do jogador vagando pelas ruas, perseguindo/atacando, nocaute cômico com estrelinhas por 5 s e fuga; estados agarrado/distraído/cão). Desbloqueios de especiais por estatísticas salvas (KOs/bloqueios).
- **Fase 3 (parcial):** tráfego (`web/src/world/traffic.js` — até 10 carros de IA com rotas A* no grafo dos blocos carregados, mão única de *_link respeitada) + pedestres (`web/src/world/pedestrians.js` — até 18 andando nas calçadas, trocando de via nos cruzamentos, travessia fora da faixa ocasional) + **Caramelo** (`web/src/npc/caramelo.js` — segue o jogador a pé, senta no carona dirigindo, teleporta se ficar pra trás; comandos **J** farejar (lugar a ≤50 m no popup), **U** distrair, **B** latir/afugentar, **H** seguir/parar; afinidade no SAVE). Pendente: semáforos, colisão Rapier de NPCs/pedestres, animações .glb.
- **Direção visual semi-realista (Second Life) adotada** (§4.13, decisão do usuário): fora o caricato; humor nas situações. Aplicado no web: avatar procedural proporcionado (~1.75 m, rosto mínimo, tecido procedural) com slots completos no SAVE (altura, corpo, pele, cabelo estilo/cor, camisa, calça, sapato) + **painel de personalização (O)** que reconstrói o avatar ao vivo; NPCs/pedestres com aparências aleatórias completas; **câmera social próxima** (5.2 m + zoom na rodinha), **modo foto (P)** que esconde o HUD e **selfie (T)**; HUD translúcido discreto; **fachadas de loja** com interior falso (pool de 10, letreiro com nome real do estabelecimento) viradas pra rua mais próxima; **loader .glb MakeHuman/Mixamo** por manifest pronto (sem asset, fallback silencioso). Pendente de asset: exportar a base no Blender (MakeHuman/MPFB2 + morphs), converter animações do Mixamo e coletar as fotos de fachada.
- **Rocketbox integrado (decisão do usuário, spec em `ROCKETBOX_NPCS.md`):** 12 avatares adultos/polícia + Beagle baixados e convertidos (`tools/rocketbox_fetch.py`, ~1,2 MB cada em `web/assets/rocketbox/`, texturas TGA→JPG/PNG 1024, miniaturas pro seletor) + 7 clipes (idle/walk/run m/f + wave). **Área de escolha de personagem**: overlay com grade de miniaturas e prévia 3D girando em frente à câmera; abre na primeira vez e por **N**/botão no painel **O**; confirmação salva `SAVE.player.appearance.rocketbox` e o avatar entra no lugar com animações por velocidade (idle/walk/run, crossfade). **Pedestres**: 6 modelos-spawn com clipes de caminhada via clone skinned (fallback procedural enquanto carrega). Polícia já vem sem pistola (meshes de arma ocultas no loader) pro guarda da Fase 4; Beagle vendorizado, troca do Caramelo pendente. Crédito MIT em `CREDITS.md`. `tools/rocketbox_to_glb.py` (Blender §3) entregue mas não executado — máquina sem Blender; o caminho runtime FBX foi validado no navegador (0 erros). **Padrão ao entrar: `Female_Adult_01` automática** (o seletor não abre mais sozinho na primeira vez; **N**/painel **O** trocam quando quiser).\n- **Visão traseira + direção estilo carro a pé:** `updatePlayerDrive` em `player.js` espelha o `stepCar` (taper de aceleração, freio→ré, arrasto, esterço suavizado com teto ∝ velocidade, giro `v/L·tanδ`, heading normalizado); sem lock-on a câmera persegue o heading (taxa 4.2/s andando, 1.1/s parada — arrastar ainda olha em volta). Com **Tab** travado, mantém o strafe de combate antigo.\n- **BlenderKit aplicado (kit urbano):** com a conta logada no navegador do usuário, o endpoint de download respondeu 200 passando `?scene_uuid=<uuid>` (retorna CDN assinado do .glb) — baixados pela 1ª leva **Cafe Chair**, **Apt Cafe Table - Round**, **Street lamp** e pela 2ª: **Vulcar Hachura** (carro, 5,6 MB), **Lowpoly tree** (3,2 MB), **Park bench**, **Trash Bin**, **Bicycle rack with 4 slots**, **Pink city bicycle** (cc_zero), **Traffic Light** e **Stylized Street Food Cart** — royalty-free, em `web/assets/blendkit/` + `citykit.json`. `web/src/world/blendkitProps.js` carrega com `DRACOLoader` e **assa as malhas** (base no chão, escala por altura/comprimento, comprimento do carro no eixo Z) pra: (a) **árvores/postes/estacionados por bloco** virarem InstancedMesh das geometrias do kit (fallback procedural sem kit; descarte de chunk não dispose geometria compartilhada), (b) **carros do tráfego** clonados do GLB, (c) props estáticos no Mirante (banco, lixeira, bike-rack+bicicleta da ciclovia, semáforo, carrinho de comida + mesa/cadeiras/postes da 1ª leva). Vias e prédios seguem do mapa real OSM/DEM (é Teresópolis de verdade); cachorro grátis no BlenderKit era só balloon-dog — Caramelo segue Rocketbox/procedural. `tools/blenderkit_fetch.py` segue como caminho com API key pra novos assets.\n- **Caramelo do BlenderKit:** o cachorro procedural de caixotes foi substituído pelo **German Shepard Dog (rigged, hair)** do BlenderKit (`web/assets/blendkit/caramelo-dog/`, 739 KB, tons caramelo/preto com leve aquecimento de cor): GLB normalizado pra 0,62 m, rumo calculado pelos ossos de cabeça/cauda do rig, pernas e canelas animadas pelos ossos `ORG-*` do próprio modelo (marcha diagonal + balanço de corpo), cauda abanando pelo osso da cauda. Fallback procedural se o GLB falhar; lógica de seguir/comandos/banco do carona intacta.\n- **Fluidez (análise de gargalos):** rebuild do minimapa/nomeadas com debounce de 1,2 s (era a cada load/unload varrendo todos os blocos), nome da rua com rejeição por caixa do segmento e intervalo 0,5 s, grafo viário com throttle de 2 s (rebuild completo só sob demanda), streaming com teto de 6 blocos simultâneos (fim da rajada ao cruzar fronteira de bloco); **malhas BK pesadas fora do instancing de bloco** (carro 200k tris e árvore 16k tris instanciados derrubavam o FPS — blocos voltaram pro procedural barato, carro BK só no tráfego **decimado por voxel** pra dezenas de k de tris e árvore BK só como herói no Mirante), sombra 1024²/±140 m, tetos de pixel ratio menores por nível e dt com teto de 0,08 (sem câmera-lenta a FPS baixo); pós começa no nível 1 (sem bloom, sobe sozinho se folgar); animação de pedestre/NPC pausada além de 140 m e tráfego em fatias além de 180 m; **painel F3** (FPS, draw calls/tris do renderer, heap, toggles de pós/GTAO/bloom/sombras/tráfego e teleporte Mirante/Centro/Alto — também via `?spawn=centro|alto`), prompt "F · Entrar no carro" no alcance, Caramelo com modelo único (procedural só se o GLB falhar) e HUD adaptativo em janela estreita. Marcas reais viram fictícias nas fachadas e nos popups (mapa em `storefront.js`); fachada de loja só encosta na linha da calçada (nunca no leito da rua), com parede de alvenaria pintada na textura; malha distante do DEM decimada à metade; boot abre só com o bloco central (vizinhos em paralelo) e o DEM distante carrega pós-abertura. Árvore BK decimada (UV preservado) voltou ao instancing com teto de 36/bloco e sem sombra; pinheiros do terraço viraram cones verde-escuros; **colisão de câmera com copas** (grade espacial de árvores, encurta o avanço da câmera); tráfego já nascido troca pro BK quando o kit carrega; estacionado só em via veicular; detalhe de grama fina perto da câmera (plano 70 m que segue o jogador). Clipes de animação em GLB (97 KB vs ~1 MB do FBX, carregados por gênero sob demanda); templates de pedestre decimados com pesos fundidos por osso; NPCs como clones Rocketbox (1 draw call); teleporte de teste com preload insistente do destino + tela de carregamento, jogador travado até o bloco central existir e vy com teto; colisão de câmera com piso de distância (1,4 m a pé / 2,5 m no carro) e copa sob o personagem ignorada — câmera nunca mais cola na cabeça. Árvores BK em **InstancedMesh2 com LOD** (lod0 decimado ≤60 m, lod1 mais decimado ≤200 m, impostor em cruz depois; culling por instância, reconstrução com debounce); cachorro simplificado offline com skins preservadas (44k→11k tris); bicicleta de 225k tris removida da cena e do manifesto. Blocos: detalhe ~1 km (FULL 2/LOAD 4), árvore BK decimada mais agressiva e teto menor, bicicleta de 225k tris fora da cena, teleporte de teste carrega os blocos do destino antes de soltar o carro (snap só a ≤60 m de via; alvo do Centro sai da Praça da Liberdade, pois o geojson de localidades não tem ponto "Centro" — o único match era Petrópolis, fora do DEM), barraca da M01 com ponto fixo de reserva e começo da missão no Centro; **presets Baixo/Médio/Alto** (pós, sombra, raios, densidade) com **resolução dinâmica 1,0→0,75×**, builds de bloco fatiados por frame, shaders pré-compilados no boot, kit urbano carregado em sequência (pico de heap menor) e texturas PBR em WebP (normais 512). Sombra em fatias de 0,4 s (autoUpdate desligado); poste/estacionado/asfalto-menor fundidos por bloco; props BK estáticos fundidos por material; floresta do terraço com 1800 instâncias sem sombra.\n- **Auditoria visual/perf (revisão externa):** pinheiros do terraço mais verdes e metade das instâncias, apron em concreto com grão fino, repetição do chão 170→600, ciclovia encostada no plano, velocímetro só dentro do veículo, Caramelo com tint caramelo mais forte, carro do jogador vira o BK decimado ao carregar o kit, **libs locais em `web/vendor/`** (three/Rapier/Draco sem CDN — inclui `math/` e `curves/`, sem os quais o módulo nem carregava), minimapa JPG (742 KB), wave fora do preload, GLBs grandes re-otimizados com Draco (carro 5,5→2,6 MB) e docs (GDD/ROCKETBOX_NPCS/CREDITS) copiados pra pasta servida `web/`.\n- **Missão 01 jogável (“O Sócio de Quatro Patas”, tutorial):** pegar o Caramelo (ele foge), despistar o Fiscal Rogério por 20 s, ir à barraca de pastel mais perto e dar nome ao cachorro (recompensa: companheiro fixo + afinidade + R$ 50); estado no SAVE, texto de objetivo no HUD e marcador no minimapa. Marcadores vermelhos de estabelecimentos removidos do mundo (clique/E usam o prédio).\n- **Correções de perf/missão (auditoria):** Mirante enxuto (floresta do terraço 1800→1000 instâncias com cone de 6 lados e tronco aberto, chão central 306→224 de grade, árvores BK por bloco por preset 6/10/14 com LOD 35/130 m, copas procedurais de bloco sem sombra e detalhe 0); montagem de bloco em fatias cooperativas (~6 ms/fatia, 2 builds simultâneos, pedidos por distância) com pior fatia contínua no painel F3; blocos pré-carregados de teleporte nascem detalhados (foco no destino + upgrade simples→detalhado ao chegar perto) — Centro volta a ter fachadas/ruas e o carro cai em via veicular; M01 estágio 2 ancorado no jogador: barraca de pastel (carrinho posicionado no alvo) a 120–300 m (ideal 200 m), teto duro de 300 m; árvore BK re-otimizada (`tools/optimize_tree_glb.py`): 3,34→0,82 MB (texturas do disco de chão 2048→256, ORM fora, metalness 0); GLBs quantizados desquantizados pra Float32 na carga (`prepareGlbScene`: getters tratam intercalado/normalizado, não-finitos sanitizados) e materiais físicos (transmission/clearcoat/ior/specular) rebaixados pra MeshStandardMaterial — fim dos erros `useProgram`/atributo, do carro degenerado e da cena 2x por quadro do cachorro; bake renormalizado pela caixa real (árvore BK 5.707→232 tris no lod0) e minimapa com retry de carga (timeout de 3 s zerava pra sempre).
\n- **Próxima:** Fase 4 — procurado/guarda municipal, veículo de fuga com dano, prisão + Seu Tião + 3 minigames.

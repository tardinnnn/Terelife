# Microsoft Rocketbox — NPCs do Teresópolis Open World

> Documento de referência para o chat de desenvolvimento. Salve na raiz do projeto ao lado do `GDD.md`.
> Fonte: https://github.com/microsoft/Microsoft-Rocketbox (commit `0943055`, out/2022). Lista conferida diretamente no repositório.

---

## 1. Licença e créditos

- Licença **MIT** (desde 12/2020): uso livre, inclusive comercial.
- **Obrigatório:** incluir o texto da licença MIT e o crédito "Microsoft Rocketbox Avatar Library" na tela/arquivo de créditos do jogo (`CREDITS.md`).
- Vale para avatares, animais e animações do repositório.

---

## 2. Como baixar só o que precisa

O repositório completo é muito grande (cerca de **95 MB por avatar**, com 4 níveis de malha e texturas TGA). Não clone tudo: use *sparse checkout*.

```bash
git clone --filter=blob:none --no-checkout https://github.com/microsoft/Microsoft-Rocketbox.git
cd Microsoft-Rocketbox
git sparse-checkout init --no-cone
git sparse-checkout set \
  /Assets/Avatars/Adults/Male_Adult_01/ \
  /Assets/Avatars/Professions/Police_Male_01/ \
  /Assets/Animations/all_animations_max_motextr_xy/
git checkout
```

Adicione na lista do `sparse-checkout set` cada pasta da seção 4 que for usar.

Estrutura de cada avatar:
```
<Nome>/Export/<Nome>.fbx          ← malha + esqueleto (contém hipoly, midpoly, lowpoly, ultralowpoly)
<Nome>/Export/<Nome>_facial.fbx   ← versão com blendshapes faciais (visemas para fala)
<Nome>/<Nome>.png                 ← miniatura (use para escolher visualmente)
<Nome>/Textures/*.tga             ← color, normal, specular (corpo, cabeça, opacidade/cabelo)
```

---

## 3. Pipeline de conversão (FBX → GLB para three.js)

Criar `tools/rocketbox_to_glb.py` (Blender em modo background) que, para cada avatar:

1. Importa o `<Nome>.fbx` (ou `_facial.fbx` para NPCs que falam).
2. **Mantém só as malhas `lowpoly` (pedestres) e `midpoly` (NPCs de missão)**; apaga `hipoly` e `ultralowpoly` (a ultralowpoly pode virar LOD distante).
3. Converte as texturas TGA para JPG 1024 px (cor) e 512 px (normal); descarta *specular* e gera *roughness* a partir dele invertido. Cabelo usa o mapa de opacidade em `alphaMode: MASK`.
4. **Remove armas e equipamento letal** (ex.: malha e texturas `*_pistol_*` dos policiais), conforme a seção 1.1 do GDD.
5. Coloca em T-pose, escala 1 unidade = 1 m, eixo Y para cima.
6. Exporta `public/npcs/<nome>.glb` com Draco/Meshopt e texturas KTX2 (meta: **< 3 MB por NPC**).

Todos os avatares compartilham o **mesmo esqueleto (Bip01, 3ds Max Biped)**, então qualquer animação da seção 5 funciona em qualquer avatar, sem retargeting. Exportar as animações como clipes `.glb` separados em `public/anims/` e aplicar via `AnimationMixer`.

---

## 4. Catálogo completo de personagens (117 pastas)

### 4.1 Adultos comuns (40) — `Assets/Avatars/Adults/`
Pedestres da cidade, clientes das lojas, passageiros do ônibus, feirantes.

| Femininos | Masculinos |
|---|---|
| Female_Adult_01 a Female_Adult_17 | Male_Adult_01 a Male_Adult_21 |
| Female_Party_01, Female_Party_02 | |

### 4.2 Crianças (4) — `Assets/Avatars/Children/`
Female_Child_01, Female_Child_02, Male_Child_01, Male_Child_02
(Crianças na praça e no ônibus. **Nunca alvo de combate**: a IA de briga deve ignorá-las.)

### 4.3 Profissões (73) — `Assets/Avatars/Professions/`

| Categoria | Pastas |
|---|---|
| Executivos | Business_Female_01–04, Business_Male_01–07 |
| Cozinha | Chef_Female_01 |
| Construção | Construction_Female_01, Construction_Male_01–08 |
| Entregador | Delivery_Male_01 |
| Festa | Female_Party_01, Female_Party_02 (duplicadas de Adults) |
| Bombeiros | Fire_Female_01–03, Fire_Male_01–07 |
| Jardineiro | Gardener_Male_01 |
| Saúde | Medical_Female_01–03, Medical_Male_01–05 |
| Militares | Military_Female_01–02, Military_Male_01–06 |
| Pilotos | Pilot_Female_01–02, Pilot_Male_01–03 |
| Polícia | Police_Female_01, Police_Male_01–07 |
| Segurança | Security_Female_01, Security_Male_01 |
| Esporte | Sports_Female_01–02, Sports_Male_01–04 |
| Lenhador | Wood_Male_01 |

### 4.4 Animais — `Assets/Animals/`
Bird_Chicken_Brown_01, Bird_Chicken_White_01, Bird_Duck_Female_01, Bird_Duck_Male_01, Bird_Goose_Grey_01, Bird_Goose_White_01, Bird_Rooster_Brown_01, Bird_Sparrow_01, Bull_Brown_01, Camel_OneHump_01, Camel_TwoHump_01, Cow_Black_01, Cow_Brown_01, Deer_Roe_Tabby_01, Dog_Beagle_01, Dog_GermanShepard_01, Donkey_Grey_01, Goat_Brown_01, Goat_White_01, Horse_Brown_01, Horse_Brown_Saddle_01, Horse_LightBrown_01, Horse_LightBrown_Saddle_01, Pig_Pink_01, Sheep_White_01

---

## 5. Animações úteis — `Assets/Animations/all_animations_max_motextr_xy/`

São ~417 animações, com versões femininas (`f_`) e masculinas (`m_`). Use a pasta `_xy` (tem deslocamento no chão para andar/correr). As mais úteis para o jogo:

| Uso no jogo | Animações |
|---|---|
| Andar | walk_neutral_01–04, walk_slow_01–02, walk_fast_01–03, walk_stroll_01–02, walk_cool_01–02, walk_self-assured, walk_funny_01–02 |
| Correr / fugir | run_neutral_01–02, run_slow_01–02, run_fast_01–02, run_funny_01–02, run_start, run_stop, walk_to_run, run_to_walk |
| Bêbado / tonto (nocaute) | walk_drunk, idle_drunk_01–02, drunk_gestic_01–02, walk_injured, run_injured, walk_bruised |
| Parado | idle_neutral_01–09, idle_breathe_01–03, idle_look_around_01–03, idle_waiting_01–02, idle_yawn_01, idle_scratch_head_01–02, idle_cough_01–02 |
| Irritado (Tias do Pombo, passageiros) | idle_angry_01–02, gestic_talk_angry_01, gestic_listen_angry_01 |
| Conversa / diálogos | gestic_talk_neutral_01–03, gestic_talk_excited_01–02, gestic_talk_nervous_01–02, gestic_talk_sad_01, gestic_shrug_01–02, gestic_laugh_low/loud/extreme |
| Prefeito Acenildo | wave_01, wave_02 (em loop) |
| Comício / multidão | cheer_01–05, claphands_01–02 |
| Emotes do jogador | dancing_neutral/cool/silly/aggressive/affective, take_picture, headphones_idle |
| Ônibus e praça | sit_chair_* (passageiros), sit_table_* (bar, pastelaria), crouch_in/idle/out (pegar pombo) |
| Rua | cell_phone_talk_01, cell_phone_textmessage, umbrella_idle_01–02 (chuva da serra), hold_bag_* (Tias do Pombo), trolley_* (feira/mercado), newspaper_* |
| Portas | knock_door, try_door_inwards, try_door_outwards |

**Não existem animações de combate** (soco, chute). Para a Fase 2, baixar do **Mixamo** e fazer o retargeting para o esqueleto Bip01 uma única vez no Blender.

---

## 6. Elenco do GDD → Rocketbox

Escolha final feita pela miniatura `<Nome>.png` de cada pasta. Sugestão de partida:

| Personagem / grupo (GDD) | Base Rocketbox | Ajuste necessário |
|---|---|---|
| Pedestres | Female_Adult_01–17, Male_Adult_01–21 | Variar cor de roupa por textura; casacos no frio |
| Guarda Municipal | Police_Male_01–07, Police_Female_01 | **Remover pistola**; retexturizar uniforme para azul-marinho com "GUARDA MUNICIPAL" |
| Seguranças da prefeitura e de loja | Security_Male_01, Security_Female_01 | — |
| Prefeito Acenildo Sorriso (fictício) | Business_Male_01–07 | Faixa de prefeito; animação wave_01 em loop |
| Fiscal Rogério | Business_Male (outro) ou Construction_Male | Colete e prancheta (documents_*) |
| Motoboy / entregas | Delivery_Male_01 | — |
| Seu Zé do Pastel | Chef ou Male_Adult | Avental e boné |
| Trabalhadores da obra (M08) | Construction_Male_01–08, Construction_Female_01 | — |
| Médicos/enfermeiros (hospital) | Medical_* | — |
| Bombeiros | Fire_* | — |
| Seu Tião, Dona Neide, Tias do Pombo | Male_Adult / Female_Adult com aparência mais velha | Escolher pela miniatura; cabelo grisalho por textura (a biblioteca não tem categoria "idosos") |
| Zé Profeta | Male_Adult | Chapéu de palha, casaco sobre bermuda, placa de papelão (malhas extras) |
| Galera EMO da praça | Female_Adult / Male_Adult jovens | Roupas e franja feitas à parte (kit EMO) |
| Crianças na praça | Children (4) | Excluídas do combate |
| **Caramelo** | Dog_Beagle_01 | Retexturizar para pelagem caramelo de vira-lata; bandana |
| Pombos | Bird_Sparrow_01 | Escalar ~1,6× e retexturizar cinza-pombo |
| Galinha/galo (briga de galo robô, feira) | Bird_Chicken_*, Bird_Rooster_Brown_01 | — |
| Cavalos (zonas rurais de Teresópolis) | Horse_* | — |

---

## 7. Comando para o chat de desenvolvimento

```
Leia GDD.md e ROCKETBOX_NPCS.md. Implemente o pipeline da seção 3 do ROCKETBOX_NPCS.md: script Blender em modo background (tools/rocketbox_to_glb.py) que converte os avatares e animações listados para public/npcs/*.glb e public/anims/*.glb, mantendo lowpoly e midpoly, texturas em KTX2, removendo armas, com meta de menos de 3 MB por NPC. Comece por 6 pedestres (Female_Adult_01–03, Male_Adult_01–03), Police_Male_01 (sem pistola), Dog_Beagle_01 retexturizado como Caramelo e as animações walk_neutral_01, run_neutral_01, idle_neutral_01, wave_01. Coloque os pedestres andando nas calçadas do bloco de streaming atual com AnimationMixer e instancing, mantendo 60 FPS. Adicione o crédito MIT em CREDITS.md. Atualize o "Estado atual" do GDD.
```

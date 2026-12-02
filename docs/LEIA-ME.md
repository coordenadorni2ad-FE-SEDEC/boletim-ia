# Boletim de Campo com IA integrada: piloto (MVP)

NI²AD / FE-SEDEC, SEDEC-RJ. Projeto **separado** do sistema em produção: não altera o app `mobilizacao`, o `painel-mobilizacao` nem a planilha de produção.

- App: https://coordenadorni2ad-fe-sedec.github.io/boletim-ia/
- Painel do piloto: https://coordenadorni2ad-fe-sedec.github.io/boletim-ia/painel/
- Teste de estresse: https://coordenadorni2ad-fe-sedec.github.io/boletim-ia/estresse.html

## Peças

| Onde | O que é |
|---|---|
| Este repositório (raiz) | O app piloto: cópia do app de produção + IA integrada. |
| `painel/` | Cópia do painel ligada só à planilha piloto. |
| `estresse.html` | Teste de estresse com as equipes de um dia de evento. |
| `docs/IA.gs` | Arquivo do Apps Script da **planilha piloto** que chama a IA. Cópia de referência: o que vale é o que está colado no Apps Script. |
| Planilha "Boletim de Campo – IA (piloto)" | Cópia do `Code-BoletimDeCampo.gs` (com `doPost` renomeado para `doPost_base`) + `IA.gs`. A chave do Groq fica só nas Propriedades do script. |

**Nenhuma chave ou código de acesso fica neste repositório.** O app é página pública. A chave do Groq (`GROQ_API_KEY`) está nas Propriedades do script da planilha piloto, e os códigos estão na aba ACESSO.

## Como funciona

1. O agente escreve, dita ou cola o que aconteceu e toca em **✨ Estruturar**.
2. O app manda o texto ao Apps Script da planilha piloto (`acao: 'estruturar'`). O Apps Script confere o código na aba ACESSO e chama o **Groq** com saída em JSON de formato fixo.
3. O app transforma o JSON no **mesmo boletim e no mesmo bloco #DADOS** que o prompt antigo produzia e abre a **mesma tela de conferência** de sempre.
4. O agente confere e envia. **Nada vai para a planilha sem a conferência humana.**

Detalhes:
- **Uma caixa só para todos os perfis.** O que já vem pronto (bloco #DADOS ou #ATUALIZAÇÃO, boletim de REDEC, tabela do SISGEO ou da CGREE, "todas as ocorrências de X foram atendidas") vai direto para a conferência, **sem gastar a IA**.
- **Saída em andamento:** ➕ Atualizar, escrever só o fato novo, **✨ Estruturar e conferir**. A IA separa linha do tempo, números, novas ocorrências e coordenadas.
- **Sem sinal ou IA fora:** o texto fica no cartão "📝 Textos aguardando a IA" e é estruturado sozinho quando der. Também pode ir como texto livre.
- **Proteger nomes** (☰ ▸ Privacidade da IA): os nomes da lista viram [P1], [P2]… antes de sair do celular e voltam na conferência.

### O que a IA monta, por perfil

| Perfil (coluna Perfil da aba ACESSO) | A IA monta |
|---|---|
| REDEC | Boletim de mobilização ou informe de município, e atualização de saída |
| CEMADEN-RJ (`CEMADEN…`) | Rio (nível e cotas em metros; converte cm) e meteorologia (chuva, vento, temperatura, umidade) |
| CESTAD | Resposta (ajuda humanitária, deslocamento, recurso, material) e ocorrência SISGEO |
| CGREE | Energia (UCs sem energia por distribuidora). A planilha CSV/Excel entra direto, sem IA |
| FE-SEDEC / ADMIN / NI²AD | Escolhe na tela: 🚨 Boletim de REDEC ou 📈 Dados de órgão |

Os tipos saem do **perfil do código** na aba ACESSO (o IA.gs procura "CEMADEN", "CESTAD", "CGREE", "ADMIN", "FESEDEC" ou "NI²AD" no texto da coluna), e não do aparelho.

### Proteções contra erro da IA

- **Modelo reserva:** quando o principal recusa por limite (429) ou erro, o Apps Script tenta o próximo modelo, sem o agente perceber.
- **Trava de evidência:** SE, ajuda humanitária, ocorrências atendidas e números de danos humanos só são aceitos se o texto do agente falar do assunto. O que cair aparece como aviso na conferência.
- **Nível de SE:** só vale se o agente escreveu o nível.
- **Coordenadas:** o sinal é corrigido (no RJ, latitude e longitude são negativas) e a IA não estima posição pelo nome do lugar.
- **Campos em texto livre:** SE, sim/não e tipo são padronizados pelo app ("Sim - SE nivel 1" vira "Sim – SE Nível I").
- **Freio por código:** até 30 chamadas por código a cada 10 minutos (`IA_LIMITE_CODIGO`).

### Regras do registro

- **Informe de município** é registro e conhecimento: não entra em "Saída em andamento". Só a mobilização operacional fica em andamento.
- **Situação vigente (painel e relatório em PDF, ligada por padrão).** Além do período escolhido, o painel inclui o que segue valendo dos 14 dias anteriores ao início do período: a última situação de cada município que não teve boletim no período, missões ainda ativas, ajudas e respostas ainda não entregues (vale a situação mais recente de cada item) e as reportagens do evento. Leituras de rio, chuva, energia, SISGEO e alertas continuam só do período. Cada item mostra a data do último registro, e desmarcar "Situação vigente" volta ao recorte só do período.
- **Boletim novo de município com situação aberta (app).** O app busca o último registro do município nos últimos 14 dias (deste aparelho ou da planilha) e traz o que o texto novo não disse: números de danos humanos, SE, ajuda humanitária, COBRADE, evento, locais e as ocorrências ainda em aberto. A conferência mostra "📋 Trazido do último boletim do município (dd/mm)". O que o texto novo disser prevalece.
- **Ajudas e respostas em andamento (app, CESTAD e FE-SEDEC).** Um cartão lista as respostas ainda não entregues, com botões "Em deslocamento" e "Entregue". Um texto livre sobre uma ajuda já lançada ("os kits de Petrópolis foram entregues") atualiza o mesmo item, em vez de criar outro: mesmo município, mesma categoria e palavras em comum na descrição. A conferência mostra "↻ atualiza o item de dd/mm".
- **Mobilização = REDEC + data + VTR + município.** A mesma VTR em municípios diferentes no mesmo dia gera missões diferentes. Se já houver saída ativa igual, o app pergunta se é nova saída ou atualização.

## Modelos e limites (Groq, plano gratuito)

Conferidos em 01/12/2026 em console.groq.com/docs/rate-limits. **O Groq pode mudar os números:** a referência é console.groq.com/settings/limits e a função `verLimitesGroq`.

| Ordem | Modelo | Tokens/min | Tokens/dia | Pedidos/dia |
|---|---|---|---|---|
| 1 (principal) | `openai/gpt-oss-120b` | 8.000 | 200.000 | 1.000 |
| 2 | `qwen/qwen3.8-27b` | 8.000 | 200.000 | 1.000 |
| 3 | `openai/gpt-oss-20b` | 8.000 | 200.000 | 1.000 |

A ordem está na propriedade `IA_MODELOS` do script: `openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b`.

Privacidade: ligar a **retenção zero (ZDR)** em console.groq.com/settings/data-controls.

## Teste de estresse (01/12/2026)

| | |
|---|---|
| Cenário | 15 equipes × (1 registro + 9 atualizações) + 20 lançamentos dos órgãos = **170 chamadas** em 60 min, com pico de 15 registros em 3 min |
| Estruturadas | **170 de 170 (100%)** |
| Espera do agente | mediana **3,5 s**, 95% em até **5,5 s**, máximo 12,5 s |
| Tokens | 256 mil, **1,5 mil por chamada** |
| Modelos | 120b até a cota do dia dele; depois qwen e 20b (69 chamadas no reserva) |
| Custo | **R$ 0,00** |

Capacidade estimada: cerca de 600 mil tokens por dia nos três modelos, ou **uns 400 envios por dia**. É mais que o dobro do pior caso previsto (150 a 170).

## Manutenção

**Atualizar o IA.gs:**
1. Planilha piloto ▸ **Extensões ▸ Apps Script** ▸ `IA.gs` ▸ Ctrl+A, colar o `docs/IA.gs` e salvar com Ctrl+S.
2. **Implantar ▸ Gerenciar implantações ▸ ✏️ ▸ Versão: Nova versão ▸ Implantar.** Sem isso, o `/exec` continua rodando a versão antiga. O endereço não muda.
3. Testes no editor: `testarIA`, `testarIAOrgaos` e `verLimitesGroq`.

**Atualizar o app:** é publicado pelo GitHub Pages a partir da branch `main`. Ao mudar o `index.html`, subir a versão do cache em `sw.js` (`boletimia-vN`) para os celulares pegarem a versão nova (abrir o app duas vezes).

**Acompanhar o uso:** a aba `USO_IA` registra cada chamada: modelo, resultado, tempo, tokens, limites restantes e, nos erros, o que o modelo tentou gerar.

**Isolamento da produção (mesmo domínio `coordenadorni2ad-fe-sedec.github.io`):**
- o app guarda os dados em `boletimia.v1` e o painel em `iapiloto-fonte`, separados da produção;
- o service worker do piloto só apaga caches `boletimia-…`;
- o painel do piloto não tem planilha padrão: nunca abre a de produção.

## Próximos passos

- Importar os rios direto da página de rios do CEMADEN-RJ (`cemadenrj.preserve.rio.br/rios/`, API pública com 176 estações, via Apps Script, sem IA). Depende de confirmar que a página é oficial e pode ser lida automaticamente.
- Ler foto (carimbo de GPS, placa, print de mapa) com um modelo de visão.
- Teste com agentes de REDEC num evento ou num simulado.

### Defeitos encontrados no app de produção (não corrigidos lá)

1. A mesma VTR em dois municípios no mesmo dia vira um registro só; o segundo apaga o primeiro.
2. O informe de município aparece em "Saída em andamento".
3. No prompt da CGREE, a linha "% DAS UCs DO MUNICÍPIO" não é lida (o app apaga o "%" do começo).

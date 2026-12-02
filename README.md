# Boletim de Campo – IA (piloto)

Piloto do NI²AD / FE-SEDEC (SEDEC-RJ): o Boletim de Campo com a IA dentro do app. O agente escreve ou cola o que aconteceu, toca em **✨ Estruturar**, a IA preenche os campos e ele confere antes de enviar.

- App: https://coordenadorni2ad-fe-sedec.github.io/boletim-ia/
- Painel do piloto: https://coordenadorni2ad-fe-sedec.github.io/boletim-ia/painel/
- Teste de estresse: https://coordenadorni2ad-fe-sedec.github.io/boletim-ia/estresse.html

Projeto separado do sistema em produção (`mobilizacao` e `painel-mobilizacao`). Usa uma planilha piloto própria, e a chave da IA (Groq) fica só nas Propriedades do Apps Script dessa planilha, nunca neste repositório.

Documentação, procedimento de atualização e resultados do teste de estresse: [docs/LEIA-ME.md](docs/LEIA-ME.md). Código do Apps Script da planilha piloto: [docs/IA.gs](docs/IA.gs).

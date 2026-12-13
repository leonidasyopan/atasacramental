# Backlog

Melhorias sugeridas a partir das instruções do Manual Geral de A Igreja de Jesus Cristo dos Santos dos Últimos Dias sobre a reunião sacramental, cruzadas com o estado atual do app. Onde o Manual diz bispo/ala, leia presidente do ramo/ramo.

Fontes: Manual Geral, capítulo 29 (Reuniões da Igreja), capítulo 19 (Música), capítulo 18 (Ordenanças e bênçãos), capítulo 30 (Chamados) e capítulo 33 (Registros e relatórios).

## Já alinhado

- Ata com presidida/dirigida, hinos, orações, assuntos do ramo, sacramento, discursantes e encerramento.
- Modo de jejum e testemunhos no primeiro domingo, sem discursantes designados.
- Convites de discurso com antecedência, tema, duração e histórico de discursantes.
- Calendário de domingos especiais e Conferência Geral.
- Frequência registrada à parte, com visitantes.
- Prévia e aprovação antes de gravar via MCP, com auditoria.

## Prioridade alta

- [ ] **Roteiro do dirigente na ordem oficial.** Gerar a pauta imprimível na ordem do Manual Geral 29.2.1.1: prelúdio, boas-vindas, reconhecimento da autoridade presidente e de líderes visitantes, anúncios mínimos, hino e oração de abertura, assuntos do ramo e da estaca, bênção de criança, confirmação, hino sacramental e sacramento, mensagens e música, hino e oração de encerramento, poslúdio. Incluir os textos-modelo de apoio, desobrigação, apresentação para ordenação ao Sacerdócio Aarônico e boas-vindas a novo membro.
- [ ] **Boas-vindas a novos membros como item próprio.** Separar de `rowsRec`: apresentação breve do novo membro e manifestação de boas-vindas da congregação, conforme o Manual Geral 29.2.1.1. Crianças já com registro, batizadas e confirmadas, são reconhecidas sem apresentação de boas-vindas.
- [ ] **Equipe do sacramento com validação de ofício.** Escala de preparar, abençoar e distribuir, validando quem pode cada função conforme o Manual Geral 18.9: preparar, mestres, sacerdotes e portadores do Sacerdócio de Melquisedeque; abençoar, sacerdotes e Melquisedeque; distribuir, diáconos em diante. Exige campo de ofício do sacerdócio no membro. Nunca registrar dignidade. Incluir checklist da mesa pronta antes da reunião.
- [ ] **Hino sacramental validado.** Marcar no catálogo quais hinos fazem referência ao sacramento ou ao sacrifício do Salvador e alertar quando o hino sacramental escolhido não for dessa lista, conforme o Manual Geral 19.3.2. Adicionar hino intermediário e número musical especial com posição entre discursos, além de prelúdio e poslúdio opcionais.
- [ ] **Planejador de tempo de 60 minutos.** Somar discursos, hinos, orações, assuntos e sacramento, com alerta de estouro. A reunião dura uma hora e o Manual não fixa número nem duração de discursos, então o app ajuda a caber sem impor formato.
- [ ] **Privacidade da ata finalizada.** Atas finalizadas legíveis por link público expõem frequência, anúncios, nomes em bênçãos de crianças, confirmações e observações de testemunhos. Criar versão pública reduzida ou link com expiração e tratar observações de testemunhos como campo interno. Registros da Igreja são sigilosos e o acesso é por chamado, conforme o Manual Geral 33.1.
- [ ] **Frequência sincronizada e conferência com o LCR.** Unificar `attendance` e `ata.frequencia`, registrar quem contou, incluir visitantes e transmissão, e marcar se já foi lançado no LCR ou no aplicativo Ferramentas do Membro, que é o registro oficial semanal conforme o Manual Geral 33.5.1.1. O app é auxiliar e não substitui o LCR.

## Prioridade média

- [ ] **Convites com antecedência e acompanhamento.** Alertas de convite pendente perto da data, lembrete de confirmação, discursante reserva e orientação na carta-convite: testemunhar de Jesus Cristo, ensinar com as escrituras e respeitar o tempo, conforme o Manual Geral 29.2.1.4. Incluir jovens e crianças na rotação, discursantes da estaca com a frequência definida pelo presidente da estaca e casos especiais de missionários que saem ou retornam.
- [ ] **Anúncios mínimos com canal certo.** Classificar cada anúncio como púlpito, impresso, eletrônico ou outra reunião, com data de validade. A maioria dos anúncios não precisa ir ao púlpito.
- [ ] **Orações com rotação.** Qualquer membro batizado pode oferecer a oração de abertura ou encerramento. Sugerir quem não ora há tempos, incluir jovens e evitar marido e mulher na mesma reunião, conforme o Manual Geral 29.6.
- [ ] **Ordenanças com fluxo completo.** Bênção e nome de criança geralmente na reunião de jejum e testemunhos; confirmação de novos conversos antes do sacramento; apresentação para ordenação ao Sacerdócio Aarônico na reunião sacramental, separando apresentação, ordenação e designação; voto contrário gera apenas uma marca de conversa privada pendente, sem nome nem motivo no app.
- [ ] **Calendário anual completo.** Apresentação anual das crianças da Primária nos últimos meses do ano, conferência do ramo, conferência da estaca, jejum deslocado quando há conferência, domingos de Natal e Páscoa e transmissão autorizada como exceção, com pausa durante o sacramento e sem gravação, conforme o Manual Geral 29.7 e 29.8.
- [ ] **Boas-vindas e reverência.** Escala de jovens para recepcionar na porta, reconhecimento de líderes visitantes com convite ao púlpito e campo de autoridade presidente do dia, que pode mudar quem preside.

## Prioridade baixa e técnica

- [ ] Leitura filtrada por data e status no MCP, pauta consolidada dos próximos domingos e histórico consolidado de discursantes no servidor.
- [ ] Reabrir ata finalizada com auditoria, ou registrar quem editou ata finalizada via MCP.
- [ ] Corrigir a divergência do campo da estaca entre `estacaNome` e `stake` e atualizar a documentação antiga.
- [ ] Relatórios com cuidado pastoral: tendências de frequência e participação sem transformar presença detalhada em vigilância e sem expor dados pessoais fora dos chamados autorizados.

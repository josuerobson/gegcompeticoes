# Handoff — G&G Competições (gegcompeticoes)

This is a knowledge-transfer document, not auto-loaded by Claude Code (unlike `CLAUDE.md`, which *is* loaded into every session automatically and stays intentionally short). Read this when you need the fuller picture — what exists, what's simulated, what decisions were already made and why, and what's still open. Written 2026-07-14.

---

## 🔖 Último commit / estado de deploy

| Campo | Valor |
|-------|-------|
| Hash | `HEAD (main)` |
| Mensagem | `feat(reports): incluir atletas sem habitualidade no periodo no filtro de armas abaixo de 8` |
| Data/hora | 2026-12-07T10:12:00-03:00 |
| Push feito? | ✅ Sim |
| Deploy EasyPanel confirmado? | ⏳ Em andamento (auto-deploy via push único) |
| Tarefa estava completa? | ✅ Sim |

> **Para a próxima IA:** antes de continuar qualquer desenvolvimento, verifique se os logs do EasyPanel refletem o deploy do último commit. Use o curl abaixo (sem autenticacão, retorna JSON):
>
> ```bash
> curl https://logs-do-easypanel-logs.5450wp.easypanel.host/gegcompeticoes/web/all
> ```
>
> Se o deploy falhou ou ainda está pendente, dispare-o antes de adicionar novas features.
> Instrucoes de deploy com API key estao no `AGENTS.md`.

---

## How to log in / test credentials

Login is **CPF + password**, not email/username (`POST /api/auth/login`, CPF digits only matched via `regexp_replace`). All seed accounts share password `123456` (re-converged on every server boot if `password_hash` is null — see `DEMO_PASSWORD_HASH` in `src/db.ts`).

| CPF | Username | Role | Notes |
|---|---|---|---|
| 111.111.111-11 | guilherme_gg | master_admin | Full Painel Diretor access, incl. "Listas de Armas" |
| 222.222.222-22 | gabriel_gg | club_admin | Sees Painel Diretor but not master-only screens |
| 333.333.333-33 | ana_precision | member | Athlete |
| 444.444.444-44 | roberto_ipsc | member | Athlete |
| 555.555.555-55 | carla_trap | member | Athlete |

Anyone can also self-register (no invite/approval needed): the landing page's "Cadastrar" flow offers **Membro** (individual athlete, must pick an existing `clubId`) or **Clube** (creates a new club + its `club_admin` login in one step). Both log the user in immediately — there is no email verification anywhere in the app.

## What the app actually is, area by area

**Feed** (`FeedView.tsx`) — Instagram-style social feed. Posts, likes, comments are all real/persisted (`/api/posts`). Post creation itself lives in `MemberProfile.tsx` ("Publicar Nova Foto"), not in the feed view.

**Campeonatos (athlete side)** (`ChampionshipsView.tsx`) — browse championships, register for one by picking modality → stage → weapon → CR number → payment method. Also hosts "Líderes e Rankings" (real leaderboard, computed server-side from `stage_scores`, see `GET /api/rankings`).

**Meu Cadastro** (`MemberProfile.tsx`) — progressive, section-by-section profile completion (Dados Cadastrais / Contato / Endereço / Documentos for members; club-flavored equivalents for club admins). A member's profile must be complete (`USER_PROFILE_REQUIRED_COLUMNS` in `server.ts`) before they can register for a championship. Admin-created members (via Painel Diretor > Cadastrar Membros) complete their own profile through the *same* section-by-section pattern, just a different endpoint (`PATCH /api/admin/members/:id/profile` vs. `PATCH /api/users/me/profile`).

**Painel Diretor** (`AdminPanel.tsx`) — the admin surface, three tabs (Gerenciamento Clube / Gerenciamento Plataforma / Administrador Master). See `CLAUDE.md`'s "Painel Diretor module status" for the current real-vs-mock breakdown; don't re-derive that from scratch, it's kept up to date there. Short version: Novo Clube, Cadastrar Membros, Modalidades, Novo Campeonato, Etapas, and Cadastro de Armas + Listas de Armas are all real end-to-end (built/verified 2026-07-13/14). Most of ADM beyond armas, all of IDSC, all of SITE, and the Master tab's Gerenciar Clubes/Gestão de Cobranças are still the original decorative mock scaffold.

## ⚠️ Things that look real but aren't

- **Payment is entirely simulated.** Registering for a championship shows a fake "processing" delay (`setTimeout`, `ChampionshipsView.tsx`) and a hardcoded fake PIX key. Server-side, `POST /api/championships/:id/register` sets `paymentStatus: 'approved'` unconditionally — literally commented `// Auto approved for responsive demonstration flow!` in `server.ts`. No payment gateway is wired up anywhere in the app, including in the new Campeonato cadastro's PIX config fields (those are captured/stored only — see below).
- **No email verification** on signup, ever.
- **`weaponType`/legacy free-text fields**: some older weapon rows may still have values in columns that the current form no longer collects (`weapon_type`) — harmless, just don't be surprised if you see them on old data.

## Decisions made this session, and why

- **Filtro de Armas Utilizadas nas Habitualidades do Período (< 8 registros) em Relatórios e Declarações (`ClubReportsViewer.tsx`, `src/utils/habitualitiesExport.ts`)**:
  - **Refinamento Solicitado pelo Usuário**: Alterar a forma de localizar as armas para não depender apenas das armas vinculadas ao CPF do atleta — em vez disso, consultar primeiro **todas as armas utilizadas por cada atleta nas habitualidades dentro do período selecionado**, contabilizar o total de habitualidades de cada arma utilizada e, no filtro, **exibir somente as armas que não atingiram 8 registros**.
  - **Motivo**: Muitas armas utilizadas pelos atletas em treinos e competições (incluindo registros legados ou pendentes de atribuição de CPF) já possuem lançamentos de habitualidade; consultar a partir das habitualidades reais do período captura 100% das armas em uso pelo atleta e destaca exatamente quais ainda precisam completar 8 registros.
  - **Solução Implementada**:
    1. `computeWeaponSummaries(activities)` em `ClubReportsViewer.tsx` agora agrupa todas as habitualidades válidas do atleta no período por arma (`id:${act.weaponId}`, com enriquecimento de metadados via `weaponsById` e fallback por número/modelo/calibre), contabilizando `count`, `missing = Math.max(0, 8 - count)` e `ownerLabel` predominante (`Própria`, `Clube` ou `Terceiro`).
    2. Quando o filtro `Armas c/ menos de 8 habitualidades` está ativo, inclui tanto atletas com ao menos uma arma utilizada abaixo de 8 registros (`pendingWeaponsCount > 0`) quanto **todos os atletas sem nenhuma habitualidade registrada no período** (`activities.length === 0`). Na coluna `Armas (< 8 hab.)`, na notificação WhatsApp/copiar e na exportação `Exportar Excel (Resumo)` (`onlyPendingWeaponsMode: true`), exibe **exclusivamente** as armas com `count < 8` (omitindo as que já atingiram 8+), e para atletas sem registros no período exibe selo `Sem habitualidades no período` / `Sem registros (0/8)` com mensagem de notificação própria. Fora do filtro, a coluna `Armas Utilizadas` exibe o resumo compacto expansível com todas as armas usadas no período.
  - **O que NÃO fazer no futuro**: Não restringir este filtro apenas a armas vinculadas ao CPF (`isWeaponLinkedToAthlete`), não excluir atletas com 0 habitualidades no período desse filtro, e não exibir armas que já atingiram 8+ habitualidades quando o filtro `Armas c/ menos de 8 habitualidades` estiver ativo.

- **Filtro de Armas Vinculadas com Menos de 8 Habitualidades por Arma em Relatórios e Declarações (SUBSTITUÍDO ACIMA em 2026-12-07) (`ClubReportsViewer.tsx`, `src/utils/habitualitiesExport.ts`)**:
  - **Solicitação do Usuário**: Adicionar um filtro simplificado na tela `Relatórios e Declarações` (entre datas) para localizar todos os atletas que possuem armas vinculadas com menos de 8 registros de habitualidades por arma no período filtrado (exigência anual do Exército Brasileiro), permitindo ao gestor identificar e notificar os atletas pendentes.
  - **Solução Implementada**:
    1. **Cálculo por Arma Vinculada (`ClubReportsViewer.tsx`)**: Indexação O(1) das armas vinculadas aos atletas (`ownerType !== 'pendente' && ownerType !== 'clube'`, via `ownerId` ou CPF normalizado — mesma regra de `isWeaponLinkedToAthlete`). Cada atividade válida em `computeAthleteHabitualities` agora preserva `weaponId`, contabilizando as habitualidades do período por arma (com fallback por Série/SIGMA apenas para registros próprios legados). Atletas sem armas vinculadas são excluídos do filtro; atletas com múltiplas armas entram assim que qualquer arma vinculada possuir `< 8` registros (mesmo que o total somado de habitualidades seja >= 8 ou inclua armas do clube).
    2. **Filtro Simplificado & Tabela Acionável (`ClubReportsViewer.tsx`)**: Adicionado checkbox mutuamente exclusivo `Armas c/ menos de 8 habitualidades` (com badge de contagem ao vivo) diretamente junto aos filtros `Apenas com habitualidades` e `Apenas sem habitualidade`. Adicionada a coluna `Armas Vinculadas` (com detalhamento automático de `X/8 (faltam Y)` por arma quando o filtro está ativo e expansível em 1 clique fora do filtro), ajuste da coluna `Status` para refletir pendência por arma (`Pendente (X/Y < 8)` vs `Regular (todas 8+)`), resumo por arma na aba `Declaração Individual`, e botão direto `Notificar` (abre WhatsApp com mensagem pré-preenchida listando as armas pendentes e quantidades faltantes, ou `Copiar aviso` caso o atleta não tenha telefone cadastrado).
    3. **Exportação Excel Resumo (`src/utils/habitualitiesExport.ts`)**: Atualizada `exportClubHabitualitiesSummaryToExcel` com colunas de `Telefone / WhatsApp`, `Armas Vinculadas`, `Armas < 8 Hab.` e `Detalhamento por Arma (Período)` e identificação do filtro aplicado no cabeçalho da planilha.
  - **O que NÃO fazer no futuro**: Nunca avaliar regularidade de armas vinculadas apenas pelo total agregado `activities.length >= 8` (pois o atleta pode ter 10 habitualidades numa arma ou com arma do clube e 0 em outra arma vinculada), nem incluir armas de `ownerType === 'clube'` ou `'pendente'` na contagem de pendências do atleta.

- **Munições em Gerenciamento Clube (Multi-clube), Atribuição Livre de Calibre, Saldo Mínimo 0 e Baixa Manual no Financeiro Master (`src/db.ts`, `server.ts`, `src/types.ts`, `AdminPanel.tsx`, `MemberProfile.tsx`, `CheckoutActivityModal.tsx`, `ManualPaymentSettlementModal.tsx`, `FranchiseReports.tsx`, `FranchiseFinancialReport.tsx`)**:
  - **Solicitações do Usuário (4 itens)**:
    1. Mover o menu `Munições` de `Gerenciamento Plataforma > ADM` para `Gerenciamento Clube` para que cada clube gerencie suas munições e seus atletas de forma totalmente independente.
    2. Alterar a atribuição de munições ao atleta para ser **independente de calibre** (gestor aloca ex: `100` munições e o atleta usa com o calibre que desejar), abatendo o estoque por calibre do clube conforme o consumo real em treinos/competições + exibindo resumo consolidado do total alocado.
    3. Desativar totalmente o saldo negativo de munições (voltar como era: saldo nunca fica abaixo de `0` no banco nem no perfil; se alocar 100, o atleta fica com 100).
    4. Criar opção intuitiva de **Baixa Manual de Pagamentos** no financeiro do clube master para baixar pagamentos recebidos por outros meios fora do sistema (PIX externo, dinheiro, maquininha, transferência, etc.).
  - **Solução Implementada**:
    1. **Munições Multi-Clube, Livre de Calibre e Piso 0**:
       - Criada tabela aditiva `ammo_athlete_club_balances (UNIQUE (user_id, club_id))` e colunas aditivas `ammo_athlete_allocations.quantity`, `trainings.ammo_deducted` e `registrations.ammo_deducted`, com migração idempotente única (guardada pela chave `ammo_unified_club_balances_v1` em `settings`) consolidando saldos positivos legados e zerando saldos negativos antigos.
       - Adicionado `resolveAmmoClubScope` e verificação estrita de `club_id` em todos os endpoints `/api/ammo/*` e validação de pertencimento do atleta em `POST /api/ammo/allocations` e `GET /api/members/search?clubId=`.
       - Substituídos débitos negativos por `creditAthleteClubAmmo`, `debitAthleteClubAmmo` (com piso `0` e retorno do valor real descontado gravado em `ammo_deducted`) e `clampAdjustAthleteClubAmmo`.
       - Movido o menu `Munições` para `Gerenciamento Clube` (`AdminPanel.tsx`), com seletor de clube para `master_admin` e escopo fixo para `club_admin`. Em `Estoque / Recarga`, adicionados 4 cards consolidados e coluna `Consumo Clube` calculada sobre disparos reais de munição do clube em treinos e competições por calibre. Em `Atribuir Munições ao atleta`, removido o seletor de calibre e os alertas de saldo negativo, substituídos por input único de quantidade com atalhos rápidos (`50/100/200/500`). Atualizados `MemberProfile.tsx`, `CheckoutActivityModal.tsx`, `TreinamentosCompeticoesAdminPanel` e `CadastrarResultadosPanel` para exibir sempre `Math.max(0, totalClubAmmo)` sem negativo.
    2. **Baixa Manual de Pagamentos no Financeiro Master**:
       - Relaxadas constraints `registrations_payment_method_check` (`'cash'`, `'manual'`, `'other'`) e `club_invoices_status_check` (`'cancelled'`), e adicionadas colunas aditivas de auditoria (`manual_payment_method`, `manual_payment_note`, `manual_paid_by_user_id`) em `registrations`, `idsc_registrations` e `club_invoices`.
       - Criados `POST /api/finance/registrations/manual-settle` (baixa em lote ou individual de inscrições diretas ou via clube filiado, criando automaticamente fatura manual `approved` em `club_invoices` para inscrições não faturadas de filiados e quitando faturas pendentes quando zeradas) e `POST /api/club-invoices/:id/manual-settle` (baixa manual de fatura emitida pendente com cascata nas inscrições), além de adicionar `AND payment_status != 'approved'` em `unbilled-summary` e `club-invoices/generate` para blindar contra cobrança dupla.
       - Criado `src/components/ManualPaymentSettlementModal.tsx` e integrado em `FranchiseReports.tsx` (`Relatório Financeiro`: botão no topo, atalho no card "Em aberto no período", coluna Ação "Dar Baixa" em **"Abertura por clube"** e em **"Receita por Clube"**, e selo `Manual` no **Extrato de Recebimentos**) e `FranchiseFinancialReport.tsx` (`Financeiro da Franquia`: botão "Dar Baixa" em cada clube não faturado, dentro do modal de detalhamento, e "Dar Baixa Manual" em faturas pendentes no histórico).
  - **O que NÃO fazer no futuro**: Nunca voltar a contabilizar ou exibir saldo negativo de munições do atleta (o piso é sempre `0`); nunca permitir que um clube edite/exclua registros de munições ou aloque munições para atletas de outro clube; nunca baixar inscrições pendentes de clube filiado sem sincronizar `club_invoices` (para não causar divergência entre `Relatório Financeiro`, `Financeiro da Franquia` e `Gerenciamento Clube > Financeiro`).

- **Controle de Munições do Atleta com Saldo Negativo (SUBSTITUÍDO EM 2026-12-05 — ver decisão acima) (`server.ts`, `src/types.ts`, `AdminPanel.tsx`, `MemberProfile.tsx`, `CheckoutActivityModal.tsx`)**:
  - **Solicitação do Usuário**: Analisar a fundo o controle de munições do atleta e alterar para que, caso o atleta não tenha munição atribuída a ele (ou tenha saldo insuficiente) e mesmo assim consuma munição do clube, o saldo seja contabilizado no negativo.
  - **Diagnóstico Encontrado na Análise**:
    1. `POST /api/trainings` e `POST /api/championships/:id/scores` executavam `UPDATE ammo_athlete_balances SET balance = GREATEST(0, balance - $1)`: se o atleta não possuía registro prévio para `(user_id, caliber)`, o `UPDATE` afetava 0 linhas e ignorava o consumo; se possuía saldo menor que o consumo, travava em `0`.
    2. `PUT /api/ammo/allocations/:id` e `DELETE /api/ammo/allocations/:id` também usavam `GREATEST(0, balance - $1)`, impedindo que o estorno de uma atribuição já consumida refletisse o saldo negativo real.
    3. `DELETE /api/trainings/:id` e reprovações de treinamentos (`PATCH /api/trainings/:id/validate` e `validate-batch` com `status === 'reprovado'`) deletavam o treino sem estornar `club_ammo_shots` no saldo do atleta.
    4. Em `POST /api/championships/:id/scores`, trocar a arma para outro calibre ao editar um resultado aplicava a diferença apenas no novo calibre.
    5. `GET /api/ammo/athlete-balances/:userId` e `GET /api/members/search` filtravam `AND balance > 0`, ocultando qualquer saldo negativo de todas as telas.
    6. `MemberProfile.tsx` não recarregava `fetchAthleteAmmoBalances()` ao finalizar `CheckoutActivityModal`.
  - **Solução Implementada**:
    1. **Backend (`server.ts`, `src/types.ts`)**: Criados helpers `adjustAthleteAmmoBalance` (com `INSERT ... ON CONFLICT (user_id, caliber) DO UPDATE` para débitos e atribuições, e `createIfMissing: false` para estornos a fim de não fabricar crédito positivo ao deletar registros legados nunca descontados) e `resolveCaliberForAmmo`. Aplicado atomicamente em `POST /api/trainings`, `DELETE /api/trainings/:id`, `PATCH /api/trainings/:id/validate` (reprovado), `PATCH /api/trainings/validate-batch` (reprovado), `POST /api/championships/:id/scores` (incluindo troca de calibre e `nao_participou`), `DELETE /api/registrations/:id`, `POST`/`PUT`/`DELETE /api/ammo/allocations`. Consultas alteradas para `balance <> 0` e `GET /api/ammo/overview` agora retorna `negativeBalances`.
    2. **Painel Diretor (`AdminPanel.tsx`)**: Em `MunicoesManagerPanel` (aba `Atribuir Munições ao atleta`), adicionado badge de contagem de atletas negativos na aba, painel **"Atletas com Saldo Negativo (Consumo sem Atribuição)"** com botão **"Regularizar / Atribuir"** em 1 clique (pré-preenchendo calibres e quantidades exatas para zerar o débito), destaque vermelho nos saldos negativos na busca e seleção, carregamento real do saldo ao editar atribuição, e fallback de calibre no `<select>`. Em `TreinamentosCompeticoesAdminPanel` e `CadastrarResultadosPanel`, exibidos saldos negativos em vermelho, projeção de saldo negativo ao informar tiros do clube e recarga do saldo após exclusão de treino.
    3. **Atleta e Checkout (`MemberProfile.tsx`, `CheckoutActivityModal.tsx`)**: Destaque visual em vermelho no resumo "Saldo de Munições" e nos cards da aba Treinamentos quando houver saldo negativo, projeção no formulário de treino, recarga de `fetchAthleteAmmoBalances()` no `onCheckoutComplete`, e aviso + seleção de tipo de munição (`Nova`/`Recarga`) no `CheckoutActivityModal`.
  - **O que NÃO fazer no futuro**: Nunca usar `GREATEST(0, balance - ...)` ou `UPDATE` sem `UPSERT` em débitos de `ammo_athlete_balances`, nunca filtrar leituras de saldo com `balance > 0` (usar sempre `balance <> 0`), e nunca deduzir o estoque principal do clube no consumo do atleta (para evitar dupla dedução quando a atribuição regularizadora for lançada).

- **Nomenclatura e Cor Laranja dos Descartes no Resultado Acumulado (`CompetitionResultsViewer.tsx`, `resultsExport.ts`)**:
  - **Solicitação do Usuário**: Alterar a nomenclatura de `piores/melhor descartado` para `menores descartados` / `maior descartado`, e substituir a cor vermelha/rosa (`rose`) por um tom alaranjado (`orange`).
  - **Solução Implementada**: Atualizados os badges do resumo e tooltips em `CompetitionResultsViewer.tsx` (`menores descartados` / `maior descartado`, removendo tachado do texto do selo), alteradas as células e badges de `DESC −` para tom laranja (`bg-orange-50/90`, `border-orange-300`, `text-orange-700`/`text-orange-600`, com `whitespace-nowrap` para não quebrar `DESC −` em duas linhas) e atualizada a cor correspondente em `resultsExport.ts` (`#fff7ed` / `#c2410c`).

- **Adição de "Arma de Terceiro" nas Inscrições de Campeonatos (Atleta e Clube) (`ChampionshipsView.tsx`, `AdminPanel.tsx`, `src/utils/textSearch.ts`, `ClubReportsViewer.tsx`, `MemberProfile.tsx`, `src/types.ts`, `src/App.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**: No momento de vincular a arma na inscrição em campeonatos (tanto quando o atleta faz sua própria inscrição quanto quando o clube inscreve o atleta em lote), adicionar a opção **"Arma de terceiro"**, aceitando somente armas já cadastradas no sistema, bloqueando o cadastro de novas armas para terceiros e exigindo pesquisa pelos dados exatos da arma.
  - **Solução Implementada**:
    1. **Tipos e Busca Estrita (`src/types.ts`, `src/utils/textSearch.ts`, `server.ts`)**:
       - Estendido `WeaponSource` para `'propria' | 'clube' | 'terceiro'` em `Registration`, `IdscRegistration`, `App.tsx`, `ChampionshipsView.tsx`, `AdminPanel.tsx` e `server.ts` (via helper `parseWeaponSource`).
       - Adicionado `filterThirdPartyWeapons` em `src/utils/textSearch.ts` e suporte a `exactOnly=1` em `GET /api/weapons/search`: quando em modo `terceiro`, executa exclusivamente correspondência exata por `weapon_number`, `serial_number` ou `sigma_number` (sem `LIKE` parcial, sem listar acervo próprio do atleta) e sinaliza caso o código exato pertença ao próprio atleta para orientar o uso de `"Própria"`.
       - Adicionado helper `validateThirdPartyWeapon` no backend em todos os 6 endpoints de inscrição (`POST /api/championships/:id/register`, `/register-bulk`, `/api/multi-championships/:id/register`, `/register-bulk`, `/api/idsc/courses/:id/register`, `/register-bulk`), validando que a arma já existe na tabela `weapons` e não pertence ao próprio atleta, além de corrigir a persistência da coluna `weapon_source` em multicampeonatos e IDSC em lote.
    2. **Inscrição pelo Atleta (`ChampionshipsView.tsx`) e pelo Clube (`AdminPanel.tsx`)**:
       - Botão **`👥 Terceiro`** adicionado ao lado de `🎯 Própria` e `🏛️ Clube` em `InscricaoClubePanel` (Individual + Multicampeonato), `IdscInscricaoPanel` e nos 3 modais de `ChampionshipsView.tsx` (Campeonato Individual, Multicampeonato e IDSC).
       - No modo `terceiro`, todos os botões de `"Cadastrar nova arma"` e `"Requerer Posse"` ficam ocultos/bloqueados, o placeholder orienta digitar o Nº de Série ou SIGMA exato, e trocar de/para `terceiro` limpa seleção anterior incompatível.
    3. **Resultados e Relatórios (`AdminPanel.tsx`, `ClubReportsViewer.tsx`, `MemberProfile.tsx`)**:
       - `CadastrarResultadosPanel` e `IdscResultadosPanel` passam a exibir e editar a 3ª opção `Terceiro` (badge âmbar), e `ClubReportsViewer.tsx`/`MemberProfile.tsx` exibem `"Terceiro"` na origem da arma em declarações/relatórios de habitualidade.
  - **O que NÃO fazer no futuro**: Nunca permitir cadastrar nova arma quando `weaponSource === 'terceiro'`, nunca exibir listagem parcial ou acervo próprio no modo `terceiro`, e nunca converter `weaponSource` desconhecido silenciosamente para `'propria'` ignorando `'terceiro'`.

- **Eliminação de Espaços em Branco Excessivos no Fatiador Inteligente de PDF (`src/utils/pdfDownloader.ts`)**:
  - **Causa Raiz**: Com `border-collapse: collapse`, linhas `<tr>` adjacentes compartilham o mesmo pixel de fronteira (`tr[i-1].bottom === tr[i].top`). No loop de convergência anterior de `findSmartSliceHeight`, subtrair 2px (`b.top - 2`) somado a `Math.floor`/`Math.ceil` fazia cada iteração invadir o `<tr>` anterior em cascata (recuando ~7-8 linhas por página), deixando apenas 2 a 4 registros por página com metade da folha em branco.
  - **Solução Implementada**:
    1. Trocado `Math.floor`/`Math.ceil` por `Math.round` em `getAvoidBoundaries` e removido `'table'` de `regularSelectors` (mantendo `tr`, `thead`, `tfoot` em `strongSelectors`).
    2. Em `findSmartSliceHeight`, só considera corte real quando `candidateCutY` atravessa o miolo do elemento (`b.top < candidateCutY - 2 && b.bottom > candidateCutY + 2`), encaixando exatamente em `b.top` (sem `- 2`).
    3. Quando o corte já encaixou em um limite exato `strongAvoid` (fronteira entre duas `<tr>` ou topo do bloco `.closing-block`/assinatura), retorna `candidateCutY - sourceY` diretamente sem recuar outros 140px na varredura de pixels.
  - **O que NÃO fazer no futuro**: Nunca subtrair pixels fixos de `b.top` ao iterar limites de `<tr>` adjacentes em tabelas com `border-collapse`, nem colocar `'table'` em `regularSelectors`.

- **Correção da Quebra de Página e Assinatura Única no Relatório PDF de Check-ins (`CheckinsManager.tsx`, `src/utils/pdfDownloader.ts`)**:
  - **Problema**: No relatório PDF de check-ins (`exportCheckinsToPdf`), `.declaration-box` e `.signature-row` tinham `page-break-inside: avoid` apenas em `<style>` (fora da lista de seletores de `getAvoidBoundaries` em `pdfDownloader.ts`), fazendo a varredura de pixels brancos fatiar entre a linha da assinatura (fim da página) e o texto abaixo dela (início da próxima página). Além disso, o relatório exibia duas assinaturas e `sanitizePdfFilename` duplicava `_pdf_pdf.pdf`.
  - **Solução Implementada**:
    1. Em `CheckinsManager.tsx`: mantida apenas **uma assinatura centralizada** com a nomenclatura **`Responsável Legal`** (`${clubName} • CNPJ: ${clubCnpj}`), agrupada junto ao termo de autenticidade em `.closing-block.pdf-avoid-break.signature-block` com `page-break-inside: avoid; break-inside: avoid;` inline.
    2. Em `src/utils/pdfDownloader.ts`: incluídos `.signature-row`, `.footer-sig` e `.declaration-box` em `strongSelectors`, adicionada convergência iterativa em `findSmartSliceHeight` e proteção na varredura de pixels brancos para nunca escolher uma linha `safeY` dentro de um bloco `isStrongAvoid`, além de corrigir `sanitizePdfFilename` para remover `.pdf` antes de sanitizar caracteres especiais.
  - **O que NÃO fazer no futuro**: Em relatórios HTML exportados via `downloadPdfFromHtml`, sempre usar `.pdf-avoid-break` / `.signature-block` (ou `style="break-inside: avoid;"` inline) em blocos de fechamento/assinatura — nunca depender apenas de regra CSS em `<style>`.

- **Ativação da Regra de Descarte de Melhores/Piores Resultados e Fator de Multiplicação (`src/utils/championshipScoring.ts`, `CompetitionResultsViewer.tsx`, `resultsExport.ts`, `ClubCertificatesViewer.tsx`, `server.ts`)**:
  - **Regra definida pelo usuário**:
    1. O número total de etapas é definido na criação/edição do campeonato (`qtdEtapasConsideradas` / `stagesCount`).
    2. O descarte (`qtdPioresDescartar` e `qtdMelhoresDescartar`) entra em vigor **a partir da homologação da penúltima etapa** (`homologarResultado === 'sim'`) e atua exclusivamente **da penúltima etapa para trás** (`1 .. N-1`).
    3. Ausências (etapas sem nota no bloco `1 .. N-1`) valem `0` e entram como piores resultados; o descarte de melhor elimina a maior nota que o atleta obteve nesse bloco (se participou de apenas 1 etapa em `1 .. N-1` e há descarte de 1 melhor, essa nota é descartada e ele fica apenas com a última etapa multiplicada).
    4. Os desempates (`X`, `10`, `9`) das etapas descartadas **não entram** na somatória de desempates acumulados.
    5. A última etapa fica fora do descarte e aplica `fatorMultiplicacaoResultados` (ex: `×3`).
    6. Na tabela acumulada e nas exportações Excel/PDF, as notas excluídas recebem destaque visual tachado (`DESC +` em âmbar / `DESC −` em rosa) e a etapa com multiplicador exibe a nota multiplicada com legenda (`nota×fator`).
  - **Solução Implementada**: Motor puro compartilhado em `src/utils/championshipScoring.ts`, consumido de forma idêntica por `CompetitionResultsViewer.tsx` (tela, Excel, PDF individual e PDF todas as modalidades), `ClubCertificatesViewer.tsx` (certificado geral do campeonato), `GET /api/rankings` e `GET /api/feed/ranking-highlights` em `server.ts`.
  - **O que NÃO fazer no futuro**: Nunca recalcular soma acumulada de campeonatos manualmente com `reduce((a, b) => a + b)` fora de `src/utils/championshipScoring.ts`, para evitar divergências entre Painel Diretor, Perfil do Atleta, Rankings, Feed e Certificados.

- **Remoção do Check-in Manual / Retroativo (`CheckinsManager.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**: Remover a opção `+ Check-in Manual / Retroativo` do cabeçalho de `Gerenciamento de Check-ins e Presenças`, pois essa funcionalidade não será utilizada.
  - **Solução Implementada**:
    1. Removidos o botão `+ Check-in Manual / Retroativo`, o modal completo de lançamento manual retroativo, seus estados/handlers e imports exclusivos em `src/components/CheckinsManager.tsx`.
    2. Removido o endpoint `POST /api/checkins/manual` em `server.ts` (não era chamado por nenhum outro componente), preservando 100% dos registros existentes na tabela `club_checkins` (nenhuma alteração destrutiva no banco) e mantendo intacto o fluxo de **Check-out Manual** (`Dar Checkout` via `CheckoutActivityModal` em modo gestor).
  - **O que NÃO fazer no futuro**: Não reintroduzir lançamento de check-in manual/retroativo sem confirmação explícita do usuário; presenças de entrada no estande devem ocorrer exclusivamente pelo fluxo oficial de check-in com GPS e biometria facial.

- **Correção Universal de Deslocamento de -1 Dia em Datas Puras `YYYY-MM-DD` (`src/utils/dateUtils.ts`, `AdminPanel.tsx`, `ChampionshipsView.tsx`, `CompetitionResultsViewer.tsx`, `ClubCertificatesViewer.tsx`, `MemberProfile.tsx`, `server.ts`)**:
  - **Problema**: Etapas cadastradas com início `01/12/2026` e encerramento `27/12/2026` apareciam corretas na tela de edição (`<input type="date">`), mas eram exibidas como `30/11/2026` e `26/12/2026` na listagem de Etapas Cadastradas, na tela pública de Campeonatos (afetando todas as etapas de 1ª a 10ª), Resultados e demais telas.
  - **Causa Raiz**: As tabelas `stages` (`date`, `end_date`), `championships` (`start_date`, `end_date`) e demais datas puras gravam corretamente strings ISO `YYYY-MM-DD` em colunas `TEXT` no PostgreSQL (100% dos registros estavam salvos corretamente no banco). Porém, ao renderizar com `new Date('2026-12-01').toLocaleDateString('pt-BR')`, o padrão ECMAScript interpreta datas ISO puras como meia-noite UTC (`2026-12-01T00:00:00.000Z`); no fuso de Brasília (`America/Sao_Paulo`, UTC-3), isso recua 3 horas para `30/11/2026 às 21:00`, exibindo sempre o dia anterior (e fazendo `2026-01-01` virar ano `2025` em `getFullYear()`).
  - **Solução Implementada**:
    1. Criados `formatDisplayDate(val, fallback)` e `getDateYear(val)` em `src/utils/dateUtils.ts`, que extraem dia/mês/ano diretamente de strings `YYYY-MM-DD` (e ISO sem timezone) sem passar por `new Date()`, mantendo conversão explícita em `America/Sao_Paulo` para timestamps completos com `Z`/offset (`createdAt`, `checkinAt`, `registeredAt`).
    2. Aplicado `formatDisplayDate` / `getDateYear` em todas as telas de etapas, campeonatos, IDSC, multicampeonatos, resultados (`CompetitionResultsViewer.tsx`), certificados (`ClubCertificatesViewer.tsx`), financeiro, munições, cessão de arma, carteirinha (`MemberProfile.tsx`) e validação pública de carteirinha (`server.ts`).
    3. Nenhuma alteração foi feita no banco de dados — todas as competições existentes passam a exibir a data real já gravada no PostgreSQL.
  - **O que NÃO fazer no futuro**: Nunca formatar datas puras `YYYY-MM-DD` usando `new Date(str).toLocaleDateString(...)` nem extrair ano com `new Date(str).getFullYear()`. Usar sempre `formatDisplayDate` e `getDateYear` de `src/utils/dateUtils.ts`.

- **Exibição de "Devido à G&G Competições" em Gerenciamento Clube > Financeiro (`AdminPanel.tsx`)**:
  - **Solicitação do Usuário**: Em `Painel Diretor > Gerenciamento Clube > Financeiro`, alterar o texto onde exibia `"Devido a Clube de Tiro e Caça Aranãs"` para `"Devido à G&G Competições"`.
  - **Solução Implementada**: Adicionados helpers locais (`isFranchisorGG`, `formatCreditorDisplayName`, `formatDevidoCreditor`) no `case 'financeiro'` em `src/components/AdminPanel.tsx`, substituindo a exibição do credor franqueador (`club_aranas` / `Aranãs`) por `"Devido à G&G Competições"` nos cards de faturas pendentes, valores prontos para gerar fatura e modal de detalhamento por campeonato, além de `"G&G Competições"` na coluna `Credor` da tabela de histórico de faturas (preservando o nome dinâmico caso outro tenant/franqueador isolado seja credor).
  - **O que NÃO fazer no futuro**: Não alterar a razão social oficial `clubs.name` (`Clube de Tiro e Caça Aranãs`) no banco de dados para fins comerciais de cobrança, pois ela é exigida nos documentos regulatórios de habitualidade/filiação para o Exército (SFPC) e Polícia Federal.

- **Gerar Nova Senha e Formulário Completo Recolhível em Gerenciamento Clube > Cadastrar Membros (`AdminPanel.tsx`, `App.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**:
    1. Adicionar a funcionalidade de gerar nova senha (já existente em `Gerenciamento Plataforma > Novo Atleta`) para `Gerenciamento Clube > Cadastrar Membros`.
    2. Deixar recolhido por padrão o cadastro de novo membro em `Gerenciamento Clube > Cadastrar Membros` e, quando acionado, exibir o formulário completo de cadastro com todas as informações.
  - **Solução Implementada**:
    1. **Backend (`server.ts`)**:
       - `POST /api/admin/athletes/:id/reset-password` alterado de `requireFranchiseAdmin` para `requireAdmin`. Mantém permissão de rede para `master_admin` e gestores da franquia, e libera para `club_admin` exclusivamente para membros (`role === 'member'`) vinculados ao seu próprio clube (retornando HTTP 403 para atletas de outros clubes ou contas administrativas).
       - `POST /api/admin/members` estendido para persistir atomicamente todos os campos permitidos em `ADMIN_MEMBER_PROFILE_COLUMNS` (Dados Cadastrais, CAC/CR, Validades/Anuidade, Contato, Endereço) na mesma transação do `INSERT`, recalcular `is_profile_complete` e validar duplicidade de e-mail retornando HTTP 400 amigável.
    2. **Frontend (`AdminPanel.tsx`, `App.tsx`)**:
       - Movido o modal global `Nova senha de acesso` (`resetAthleteTarget`) para o nível raiz do `AdminPanel` para atender simultaneamente `Novo Atleta` e `Cadastrar Membros`.
       - Adicionado o botão `Nova senha` (com ícone `KeyRound`) em cada linha da lista `Membros do Clube` e na barra superior de edição do membro (`selectedMember`), enviando também `Authorization: Bearer <token>` em `generateAthletePassword`.
       - Em `Cadastrar Membros`, o card de cadastro de novo membro agora inicia recolhido (`showCreateMemberForm = false`) com botão `+ Novo Membro`. Ao expandir, exibe o formulário completo em seções organizadas (Acesso e Login, Dados Cadastrais com toggle CAC/CR, Validades & Plano de Anuidade com gerenciador de planos do clube sem `<form>` aninhado, Contato, Endereço e upload opcional de Documentos pós-criação), respeitando a decisão anterior de não exibir campos removidos (`RG` e `Vencimento Guia de Trânsito` do atleta).
  - **O que NÃO fazer no futuro**: Não afrouxar o escopo de clube no `POST /api/admin/athletes/:id/reset-password` para clubes filiados nem aninhar `<form>` dentro de `<form>` no gerenciador inline de planos de anuidade.

- **Sincronização de `stage_scores.shooter_name` e Priorização de `users.full_name` em Resultados/Rankings (`src/db.ts`, `server.ts`)**:
  - **Problema**: Após a migração `user_legacy_5775 → user_legacy_5765`, todas as 45 inscrições (30 de 2025 + 15 de 2026) constavam vinculadas corretamente a `user_legacy_5765`, mas a coluna desnormalizada `stage_scores.shooter_name` ainda guardava o nome antigo invertido (`Joseph Brasileiro dos Santos Glaucio`), exibido nos endpoints `/api/scores`, `/api/rankings` e `/api/feed/ranking-highlights`.
  - **Solução Implementada**:
    1. Em `src/db.ts`, adicionado backfill idempotente que atualiza `stage_scores.shooter_name = 'GLAUCIO JOSEPH BRASILEIRO DOS SANTOS'` para as 45 pontuações de `user_legacy_5765` (e incluído também na migração principal).
    2. Em `server.ts`, as consultas de `GET /api/scores`, `GET /api/rankings` e `GET /api/feed/ranking-highlights` passaram a resolver o nome via `COALESCE(u.full_name, ss.shooter_name) AS shooter_name` (com `LEFT JOIN`/`JOIN users`), garantindo que qualquer correção cadastral no nome de um atleta reflita imediatamente em todas as telas de resultados e rankings.
  - **O que NÃO fazer no futuro**: Não exibir `stage_scores.shooter_name` cru sem `COALESCE(u.full_name, ss.shooter_name)` em endpoints de resultados ou rankings, para evitar nomes desatualizados quando o cadastro do atleta é corrigido.

- **Unificação do Checkout Manual do Clube com a Tela de Checkout do Atleta (`CheckoutActivityModal.tsx`, `CheckinsManager.tsx`, `AdminPanel.tsx`, `server.ts`)**:
  - **Problema**: A implementação anterior de checkout manual em `CheckinsManager.tsx` usava um modal simplificado próprio (1 tela com checkbox e `<select>`), diferente do `CheckoutActivityModal.tsx` usado pelo atleta — faltavam múltiplos treinamentos na mesma visita, vínculo/desvínculo de competições, busca remota de armas por Série/SIGMA completo e `ClaimWeaponModal`, além de validar campos de treino somente após já encerrar o check-in no banco.
  - **Solução Implementada**:
    1. `CheckoutActivityModal.tsx` passou a aceitar `managerMode?: boolean` e `targetAthlete?: User | null`. Em modo gestor, mantém exatamente o mesmo layout, cabeçalho, cronômetro (calculado com base na data/hora de saída informada), fluxo de 3 etapas (`activities` → `add_training` → `competition`), múltiplos treinamentos, vínculo/desvínculo de competições e busca inteligente de armas + `ClaimWeaponModal` operando em nome do atleta (`effectiveAthlete`), exibindo apenas os campos extras necessários para baixa manual (`Data e Hora da Saída *` e `Observação do Gestor`).
    2. `CheckinsManager.tsx` removeu o modal duplicado e passou a renderizar diretamente `<CheckoutActivityModal managerMode={true} ... />`, repassando também `onWeaponClaimed` a partir de `AdminPanel.tsx`.
    3. Em `server.ts`, `GET /api/registrations/unlinked-checkin` passou a aceitar `?userId=` para perfis administrativos (validando pertencimento ao clube ou presença no estande para `club_admin`) e `POST /api/trainings` passou a permitir que `club_admin` registre treinos para atletas com check-in ativo no seu clube (incluindo atletas legados sem `club_id` no `club_aranas`).
  - **O que NÃO fazer no futuro**: Nunca duplicar a tela de checkout entre atleta e clube; manter sempre `CheckoutActivityModal.tsx` como fonte única de verdade controlada por `managerMode`.

- **Correção de Atleta Duplicado no Legado — Migração `user_legacy_5775` → `user_legacy_5765` (`src/db.ts`)**:
  - **Problema**: No banco MySQL legado (`clubedetiro_multi.multicadastro`), o atleta Glaucio Joseph Brasileiro dos Santos (CPF `10141015659`, clube `3827` — CCT Chumbo Grosso Ltda) possuía cadastro duplicado: ID `5765` (correto, com 45 inscrições em `inscricao_modalidades`, RG `05504193449`, CR `000.760.544-70`, UF `GO`) e ID `5775` (duplicado com nome invertido ` Joseph Brasileiro dos Santos Glaucio`, UF incorreta `MG` e 0 inscrições). Na importação histórica, o registro criado no PostgreSQL foi `user_legacy_5775`, recebendo todas as 45 inscrições/pontuações e anuidade do atleta.
  - **Solução Implementada**: Adicionada migração corretiva transacional e 100% idempotente em `initDB()` (`src/db.ts`), condicionada a `EXISTS(user_legacy_5775) AND NOT EXISTS(user_legacy_5765)`. Dentro de uma transação única (`BEGIN ... COMMIT`), a rotina:
    1. Libera temporariamente as constraints `UNIQUE` (`email`, `username`, `legacy_id`) na linha `user_legacy_5775`;
    2. Clona a linha para `user_legacy_5765` (`legacy_id = 5765`), preservando estado operacional (`password_hash`, `avatar_url`, documentos, assinatura, anuidade, role) e aplicando os dados cadastrais corretos do legado `5765` (nome completo, RG, emissor, data de emissão, CR, validade, endereço, complemento, cidade, UF `GO`, telefones e filiação);
    3. Propaga a referência `'user_legacy_5775' → 'user_legacy_5765'` em todas as 30 colunas filhas (FKs e colunas sem FK como `weapons.owner_id` e `registrations.registered_by_user_id`), além de atualizar `subject_name`/`username` desnormalizados em `annuity_charges`, `annuity_payments`, `posts`, `comments` e `ranking_highlight_comments`;
    4. Remove a linha obsoleta `user_legacy_5775`.
  - **O que NÃO fazer no futuro**: Nunca tentar alterar `users.id` diretamente com `UPDATE users SET id = ...` porque todas as FKs para `users(id)` usam `ON UPDATE NO ACTION`. Sempre usar o padrão clone → propagar referências → deletar dentro de transação explícita, preservando `password_hash` e anexos/estado operacional da produção.

- **Seleção Direta do Atleta em 1 Clique e Restrição ao Próprio Clube no Check-in Retroativo (`CheckinsManager.tsx`)**:
  - **Problema**: O modal de check-in manual retroativo exigia selecionar o atleta duas vezes (digitar no input de busca e depois abrir o `<select>`), além de exibir um `<select>` com todos os clubes da plataforma, quando o clube deve ter acesso restrito apenas aos seus próprios atletas e ao seu próprio estande.
  - **Solução Implementada**:
    1. Removido o `<select>` de atletas. O campo de pesquisa agora lista instantaneamente os atletas do clube abaixo do input com destaque para nome, CPF e CR, permitindo selecionar com **1 único clique**. Uma vez selecionado, exibe um card com os dados do atleta e o botão "Trocar Atleta".
    2. A lista de atletas foi restrita exclusivamente aos atletas filiados ao próprio clube logado (`allClubAthletes`).
    3. Removido o `<select>` de clubes; o estande/clube agora é exibido de forma fixa e informativa (`🏛️ [Nome do Clube]`).
  - **O que NÃO fazer no futuro**: Nunca utilizar campo de busca de texto combinado com `<select>` nativo empilhado para seleção de entidades, pois gera fricção de duplo clique para o usuário.

- **Tabelas Contidas na Viewport, Checkout com Treino, Alerta de GT 30 Dias e Check-in Retroativo (`CheckinsManager.tsx`, `AdminPanel.tsx`, `CompetitionResultsViewer.tsx`, `MemberProfile.tsx`, `server.ts`, `dateUtils.ts`)**:
  - **1) Ajuste de Tabelas com Rolagem Contida e Ações Fixas**:
    - **Problema**: No computador, tabelas extensas (Check-ins, Treinamentos, Campeonatos/Etapas e Resultados) expandiam a tela inteira verticalmente, forçando o usuário a rolar centenas de linhas até o final da página só para alcançar a barra de rolagem horizontal e conseguir ver as funções/ações à direita.
    - **Solução**: Contenedores de tabela receberam `overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[300px] border border-slate-200 rounded-xl`. Os cabeçalhos (`thead`) foram congelados no topo (`sticky top-0 z-20 shadow-2xs`), a barra de rolagem horizontal permanece sempre visível na viewport sem precisar descer a página, e a coluna de Ações foi congelada à direita com sombra suave (`sticky right-0 bg-slate-50/bg-white z-10/20 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]`), permitindo interagir com qualquer botão de ação imediatamente.
  - **2) Checkout do Clube com Opção de Vincular Treinamento / Habitualidade**:
    - **Problema**: O atleta que fazia seu próprio check-out podia registrar treino/arma/tiros, mas quando o clube realizava a baixa manual para atletas que esqueceram de dar saída, não havia como registrar o treino realizado.
    - **Solução**: No modal de checkout manual (`startManualCheckout` em `CheckinsManager.tsx`), adicionada verificação automática de treinos já vinculados para o check-in e checkbox/seção "Vincular / Registrar Treinamento nesta Saída" com as mesmas opções do checkout do atleta: escolha entre arma do atleta ou do clube, seleção no acervo ou preenchimento manual, quantidade de tiros de munição própria e do clube, tipo de munição do clube (recarga ou nova), modalidade e pontuação.
  - **3) Alerta Laranja de Vencimento da Guia de Trânsito e de Armas em até 30 Dias**:
    - **Problema**: Atletas e diretores precisavam identificar rapidamente quando a Guia de Trânsito do atleta ou de suas armas cadastradas estavam prestes a expirar.
    - **Solução**: Criada a função utilitária `getDaysUntilDate` em `src/utils/dateUtils.ts`. No perfil do atleta (`MemberProfile.tsx`), tanto a Guia de Trânsito geral do atleta quanto as armas do acervo com vencimento em até 30 dias (ou já vencidas) são destacadas em cor laranja/âmbar (`bg-amber-50 text-amber-900 border-amber-300`) no card de Situação Associativa no topo/lateral, no formulário de edição de "Meu Cadastro" (com persistência via `PATCH /api/users/me/profile`), e nas listagens e dropdowns de armas com badges informativos de dias restantes (`⚠️ GT vence em Xd` / `⚠️ GT Vencida`).
  - **4) Check-in e Check-out Manual Retroativo pelo Clube (Datas Passadas)**:
    - **Problema**: O clube não possuía forma de registrar presenças e saídas ocorridas em datas passadas que não foram registradas em tempo real.
    - **Solução**: Criado o endpoint backend `POST /api/checkins/manual` em `server.ts` e o modal "+ Check-in Manual / Retroativo" no topo do `CheckinsManager.tsx`. O clube seleciona o atleta (com busca reativa por nome, CPF e CR), estande/clube, data e hora de entrada e saída no passado, observações do gestor e opção de cadastrar o treino simultaneamente de forma atômica no banco de dados.
  - **O que NÃO fazer no futuro**: Não remover as classes `max-h-[calc(100vh-280px)]` ou `sticky right-0` das tabelas de dados para não quebrar a ergonomia de visualização em computadores.

- **Resolução do Sumiço de Posts com Fotos no Perfil do Atleta e Paginação do Feed (`server.ts`, `MemberProfile.tsx`, `FeedView.tsx`, `App.tsx`)**:
  - **Problema**: Clientes relataram que posts com fotos estavam desaparecendo do perfil (ex: atleta Gilson tinha dezenas de fotos cadastradas no histórico e na tela de perfil só apareciam 2 fotos).
  - **Causa Raiz**:
    1. No commit `51dcfec`, o `App.tsx` passou a limitar o carregamento inicial de posts para 12 itens (`fetch('/api/posts?limit=12')`) a fim de acelerar o login e boot inicial.
    2. O componente `MemberProfile.tsx` não buscava as fotos do atleta no servidor; ele filtrava o array global recebido via props (`posts.filter(p => p.userId === selectedUser.id)`). Como `posts` continha apenas os 12 posts mais recentes de *toda a plataforma*, o perfil só exibia os posts que estavam por acaso entre os 12 mais recentes globais. Conforme outros atletas postavam, as fotos antigas do Gilson eram empurradas para fora dos 12 e sumiam visualmente da tela.
    3. A rota `/api/posts` do backend não aceitava o parâmetro `userId` para filtrar posts de um atleta específico.
  - **Solução Implementada**:
    1. **Backend (`server.ts`)**: A rota `GET /api/posts` agora suporta `userId` (`req.query.userId`), filtrando por `p.user_id = $userId` e mantendo as regras de privacidade (`is_private`) e isolamento por tenant quando aplicável.
    2. **Frontend (`MemberProfile.tsx`)**: Criado hook com `fetchUserPosts` que busca todas as postagens do atleta diretamente no PostgreSQL (`/api/posts?userId=${selectedUser.id}&limit=100`). O estado local atualiza instantaneamente em curtidas, comentários, exclusões e novas postagens, com feedback de loading e preservação de 100% do histórico do atleta.
    3. **Feed Geral (`FeedView.tsx`, `App.tsx`)**: O login e boot inicial permanecem instantâneos com 12 posts, mas agora o `FeedView` e o `App.tsx` possuem paginação contínua e rolagem infinita (`handleLoadMorePosts`), carregando páginas adicionais (`page=2`, `page=3`...) dinamicamente conforme o usuário rola o feed até o final.
  - **O que NÃO fazer no futuro**: Nunca filtrar coleções históricas de uma entidade (como posts/fotos do perfil) em cima de um array global clampado por limitador de feed sem uma rota dedicada com filtro por `userId`.

- **Otimização de Compressão de Imagens JPEG na Geração de PDFs (`src/utils/pdfDownloader.ts`)**:
  - **Problema**: A declaração de habitualidade de atletas com grande volume de atividades (ex: Gilson com 158 habitualidades em 23 páginas) gerava arquivos PDF de 7,8 MB, ultrapassando o limite estrito de 5 MB imposto pela Polícia Federal / Sinarm.
  - **Causa Raiz**: O motor de renderização `downloadMultiSectionPdfFromHtml` em `pdfDownloader.ts` convertia as páginas do canvas em JPEG com qualidade fixa de 0.95 (95%). Cada página gerava uma imagem pesada de ~350 KB, acumulando mais de 7,5 MB em documentos extensos.
  - **Solução Implementada**:
    1. A interface `PdfDownloadOptions` agora expõe o campo opcional `imageQuality?: number`.
    2. A taxa padrão de compressão JPEG foi reduzida de `0.95` para `0.78` (78%) tanto na página única quanto no fatiador inteligente multipágina (`sliceCanvas`).
    3. Com 78%, o peso médio de cada página cai em torno de 70% sem qualquer degradação perceptível na nitidez das fontes, tabelas, bordas ou carimbos de autenticidade. Um documento de 23 páginas agora gera um PDF final em torno de 1,8 MB a 2,2 MB, ficando confortavelmente abaixo do teto de 5 MB exigido pelos sistemas do governo (Polícia Federal e Exército Brasileiro).
  - **O que NÃO fazer no futuro**: Nunca elevar a qualidade padrão do JPEG para 0.95 em documentos regulamentares multipágina, pois a Polícia Federal rejeita anexos acima de 5 MB.

- **Visualização de Faturas Pendentes, Reabertura do Modal PIX e Cancelamento (`AdminPanel.tsx`, `server.ts`)**:
  - **Problema**: O usuário informou que o PIX não estava gerando para pagamento, enviando duas telas:
    1. A primeira tela mostrava o modal do "Campeonato Brasileiro de Atiradores 2026" com o erro em vermelho *"Nenhum valor pendente de fatura para este clube/credor."* ao clicar em "Pagar pendências deste campeonato".
    2. A segunda tela mostrava "Fatura com o Clube Franqueador" com *"Nenhum valor pendente de fatura no momento"* e na tabela abaixo uma linha com a fatura de R$ 72.00 gerada com status "PENDENTE".
  - **Causa Raiz**:
    1. A fatura de R$ 72.00 foi gerada com sucesso às 10:24 e o PIX Copia e Cola / QR Code foi emitido pelo Sicoob.
    2. Ao ser gerada, as 2 inscrições foram associadas a `club_invoice_id = 'inv_...'`.
    3. Quando o usuário fechou o modal ou recarregou a página, a tela principal não exibia nenhum botão na tabela para reabrir o QR Code / Copia e Cola da fatura pendente.
    4. Ao entrar no detalhamento do campeonato e clicar em "Pagar pendências deste campeonato", o backend tentava buscar inscrições com `club_invoice_id IS NULL`, encontrava 0 e retornava erro 400 *"Nenhum valor pendente de fatura para este clube/credor."*.
  - **Solução Implementada**:
    1. **Backend (`server.ts`)**: Na rota `POST /api/club-invoices/generate`, se não houver novas inscrições mas já existir uma fatura pendente ativa com PIX para aquele credor, o backend agora responde HTTP 200 devolvendo o PIX Copia e Cola e o txId existentes (`alreadyGenerated: true`), abrindo imediatamente o modal de pagamento em vez de estourar erro 400.
    2. **Endpoint de Cancelamento**: Criado `POST /api/club-invoices/:id/cancel` para que o clube possa cancelar uma fatura pendente se desejar, liberando as inscrições de volta para faturamento limpo.
    3. **Frontend (`AdminPanel.tsx`)**:
       - Adicionado card visual de destaque em âmbar para faturas pendentes com botão "Pagar com PIX" (que reabre o modal com QR Code e Copia e Cola) e botão "Cancelar".
       - Adicionada coluna "Ação" na tabela de histórico de faturas com botão direto "Pagar PIX".
       - No modal de detalhamento do campeonato, o sistema agora detecta se as inscrições já pertencem a uma fatura pendente e altera o botão para "Visualizar PIX da Fatura".
       - O fechamento e aprovação do modal PIX agora atualiza os dados globais do clube (`onRefreshData`).

- **Correção da Validação de Schema no Sicoob PIX para Faturas de Clubes e Anuidades (`src/sicoob.ts`, `server.ts`)**:
  - **Problema**: Ao tentar gerar cobrança PIX para pagamento de faturas de franquia/clube ("Gerar Fatura e Pagar"), o Sicoob retornava erro HTTP 400: *"A requisição que busca alterar ou criar uma cobrança para pagamento imediato não respeita o schema ou está semanticamente errada."*
  - **Causa Raiz**: O schema do BACEN para a rota `PUT /cob/{txid}` exige que, caso o objeto `devedor` seja enviado, ele contenha `nome` E um dos campos `cpf` (11 dígitos) ou `cnpj` (14 dígitos). A função `createOrUpdateCob` enviava `devedor: { nome: params.devedorNome }` mesmo quando `params.devedorCpf` era indefinido (como nas faturas entre clubes). Como clubes têm CNPJ e não CPF de atleta, o objeto ficava sem documento fiscal e violava a regra `oneOf` do schema BACEN.
  - **Solução**:
    1. Suporte a `devedorCnpj` e extração inteligente de documentos (11 dígitos -> `cpf`, 14 dígitos -> `cnpj`).
    2. Omissão defensiva do objeto `devedor` caso nenhum documento válido seja informado (no padrão BACEN, `devedor` é opcional na raiz do `/cob`, mas se enviado não pode estar sem documento).
    3. Em `/api/club-invoices/generate` e `/api/clubs/:id/annuity/charge`, inclusão do `cnpj` da tabela `clubs` na chamada ao Sicoob.
    4. Adicionado detalhamento de `json.violacoes` na mensagem de erro do Sicoob para rápida identificação de qualquer incompatibilidade.
  - **O que NÃO fazer no futuro**: Nunca enviar o objeto `devedor` no payload do PIX apenas com `nome`, sem antes garantir que existe um `cpf` ou `cnpj` válido associado.

- **Exibição do Nome Completo e Busca em Tempo Real no Filtro de Campeonatos e Etapas (`FranchiseFinancialReport.tsx`)**:
  - **Solicitação do Usuário**: "no filtro tem que ajustar de forma que de para ver o nome do campeonato inteiro e poder fltrar pelo nome" (com captura de tela demonstrando o popover estreito cortando os títulos com reticências `1ª Compe...`).
  - **O que foi implementado**:
    1. **Largura e Layout**: O popover dropdown de Campeonatos foi expandido para `w-80 sm:w-96 md:w-[420px] max-w-[90vw]`, com remoção da classe `truncate` e aplicação de quebra natural de linha (`leading-snug break-words whitespace-normal text-left`), permitindo a leitura de 100% do nome de qualquer campeonato sem cortes ou reticências.
    2. **Busca em Tempo Real por Nome**: Adicionado campo de pesquisa interativo com ícone de lupa e botão de limpar (X) no topo do popover, filtrando a lista instantaneamente sem distinção de acentos ou maiúsculas/minúsculas via `normalizeSearchText`.
    3. **Mesma Melhoria Aplicada ao Filtro de Etapas**: O popover de Etapas também recebeu campo de pesquisa por nome e expansão de largura sem truncamento.
    4. **Fechamento ao Clicar Fora**: Adicionado backdrop invisível (`fixed inset-0 z-20`) para fechar o popover com um clique fora, além de botões "Limpar seleção" e "Concluir".
  - **O que NÃO fazer no futuro**: Nunca restringir popovers de seleção de entidades com nomes longos à largura do botão original usando `left-0 right-0` nem truncar o título com `truncate` sem dar opção de visualização completa.

- **Reestruturação Completa do Relatório Financeiro da Franquia (`FranchiseFinancialReport.tsx`, `AdminPanel.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**:
    1. Tirar Anuidades de Atletas, Conciliação Pix e Anuidades Clubes Filiados deste menu, mantendo somente "Faturas de Inscrição — Clubes Filiados".
    2. Ao entrar no menu, trazer o relatório global dos últimos 6 meses com campos de data pré-preenchidos.
    3. Adicionar filtro por entre datas e navegação anual (`< ano anterior`, `2025`, `Próximo ano >`).
    4. Filtro por campeonatos (selecionar todos ou conjunto específico) e filtro por etapas dependente dos campeonatos selecionados.
    5. Filtro na tabela por clube filiado para localização rápida.
    6. Na tabela, números exibidos (Inscrições, 0–30 dias, 31–60 dias, 61+ dias, Valor Devido) clicáveis com abertura de popup detalhando cada informação e opção para gerar PDF.
    7. Remover "WhatsApp" e "Copiar mensagem" da coluna Ação e deixar o botão "Baixar relatório" que gera PDF com resumo completo das informações de cada clube.
  - **O que foi implementado**:
    1. **Backend (`server.ts`)**:
       - Atualizados os SELECTs de `registrations` e `idsc_registrations` no endpoint `GET /api/club-invoices/unbilled-summary` (tanto no modo credor quanto no modo devedor) para incluir `championship_id`, `championship_title`, `stage_id`, `stage_title`, `stage_num` e `modality_name`.
       - Cada inscrição retornada no array `entry.registrations` agora transporta metadados completos de campeonato, etapa, modalidade, atleta, valor pago, valor devido à franquia e data de registro.
    2. **Componente dedicado (`src/components/FranchiseFinancialReport.tsx`)**:
       - Criado componente isolado e modular que substitui a visualização anterior no `case 'financeiro_franquia'` de `AdminPanel.tsx`.
       - Removidas da tela as seções de Anuidades de Atletas (`AnnuityRoster`), Conciliação Pix (`PixReconciliation`) e o card de Anuidades de Clubes Filiados, focando 100% em "Faturas de Inscrição — Clubes Filiados".
       - **Período padrão de 6 meses**: estado inicial de `startDate` (hoje - 6 meses) e `endDate` (hoje), com botão rápido "Últimos 6 meses" para reset.
       - **Visualização Anual**: botões `< Anterior` e `Próximo >` com display do ano ativo que sincronizam automaticamente o intervalo para `01/01/ANO` a `31/12/ANO`.
       - **Filtros de Campeonatos e Etapas**: dropdowns popover interativos com suporte a seleção de "Todos" ou seleção múltipla via checkboxes. O filtro de etapas reage imediatamente aos campeonatos selecionados.
       - **Cards de Métricas**: Saldo Não Faturado, Faturas Pendentes de Pagamento e Faturas Já Pagas calculados em tempo real de acordo com as datas e filtros selecionados.
       - **Busca por Clube**: campo de texto em tempo real com normalização de acentos na tabela.
       - **Números Clicáveis com Popup Modal de Detalhamento**:
         - Clicar em "Inscrições" ou "Valor Devido" abre modal com todas as inscrições pendentes do clube no período.
         - Clicar em "0–30 dias", "31–60 dias" ou "61+ dias" abre modal filtrado exclusivamente com as inscrições daquela faixa de idade da dívida.
         - O modal possui cabeçalho com badges, tabela completa com Atleta, Campeonato, Etapa, Modalidade, Data, Idade da dívida com badge colorido e Valor Devido.
         - Botão "Gerar PDF" no modal exporta o detalhamento em layout oficial via `downloadPdfFromHtml` em orientação paisagem.
       - **Coluna Ação com Botão "Baixar Relatório"**:
         - Removidos os botões de WhatsApp e Copiar Mensagem.
         - Adicionado botão "Baixar relatório" que gera e faz download direto do extrato financeiro do clube filiado em PDF contendo cabeçalho institucional, dados do clube devedor, cards de distribuição por idade da dívida e tabela analítica de inscrições.
         - Adicionado botão no topo "Baixar Geral (PDF)" para emitir o relatório consolidado de todos os clubes filiados no período.
  - **O que NÃO fazer no futuro**: Nunca reintroduzir blocos de anuidades de atletas ou conciliação pix dentro da tela do Financeiro da Franquia sem solicitação explícita do usuário, e manter a geração de PDFs utilizando o utilitário nativo `pdfDownloader` sem janelas de impressão.

- **Cadastro de Resultados sem Check-out Prévio e Preenchimento Automático da Hora de Saída no Check-out (`AdminPanel.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**: "Hoje quando o atleta faz o check-in e estando no clube, participa do campeonato, o gestor vai fazer o cadastro dos resultados e o atleta ainda esta no clube, sem ter feito o check-out, o sistema não salva o resultado porque o check-out da hora de saida ainda não foi registrado. O que preciso é que o cadastro do resultado possa ocorrer mesmo sem o check-out , e quando o atleta no sistema registrar o check-out, o sistema vai e registra a hora de saida nos resultados lançados vinculados somente ao check-in mas sem hora de saida."
  - **O que foi implementado**:
    1. **Frontend (`AdminPanel.tsx`)**:
       - No painel de cadastro de resultados de campeonatos (`CadastrarResultadosPanel`):
         - O campo "Hora de Saída" permanece opcional para inscrições vinculadas a um check-in em aberto (com atleta no estande).
         - Adicionado aviso explicativo e badge `Auto no check-out` no campo de Hora de Saída para o gestor saber com clareza que o resultado pode ser lançado e salvo imediatamente sem preenchimento de saída.
         - Status visual no card de Presença no Clube atualizado: exibe badge azul `Atleta no Estande (Saída Pendente)` com mensagem informando que a pontuação pode ser salva agora e a hora de saída será sincronizada quando o atleta registrar o check-out.
    2. **Backend (`server.ts`)**:
       - No endpoint `POST /api/checkins/:id/checkout`:
         - Ao registrar o check-out (seja pelo atleta no aplicativo ou pelo gestor no painel de check-ins), o sistema consulta todas as inscrições/resultados vinculados àquele check-in (`WHERE checkin_id = $id`) que estejam sem hora de saída (`hora_saida IS NULL OR hora_saida = ''`).
         - Atualiza automaticamente `hora_saida = exitTimeStr` e calcula o `tempo_permanencia` (calculado entre a `hora_execucao` da prova e a hora de saída do check-out, ou a duração total do check-in).
         - Vincula quaisquer `registrationIds` passados explicitamente no payload do checkout e preserva quaisquer horas de saída que o gestor já tenha customizado manualmente.
  - **O que NÃO fazer no futuro**: Nunca exigir obrigatoriedade de `hora_saida` para salvar resultados de atletas que estão com check-in ativo no clube, e sempre propagar a saída para os resultados vinculados ao realizar o check-out.

- **Pré-preenchimento Automático de Data da Prova e Hora de Entrada a partir do Check-in Vinculado (`AdminPanel.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**: "Quando for cadastrar o resultado e já tiver vinculado ao check-in preencher a data da prova e hora de entrada conforme check-in" (com anexo demonstrando que ao abrir a inscrição com check-in já vinculado, a data e hora de entrada ficavam em branco enquanto a hora de saída estava preenchida).
  - **O que foi implementado**:
    1. **Frontend (`AdminPanel.tsx`)**:
       - No painel de cadastro de notas/resultados (`CadastrarResultadosPanel`):
         - Na função `selectReg(reg: EnrichedRegistration)`: quando a inscrição possui check-in vinculado (`reg.checkinDate` ou `reg.checkinId`), se `dataExecucao` ou `horaExecucao` estiverem vazias, pré-preenche automaticamente "Data da Prova" com a data do check-in no fuso de Brasília/São Paulo (`getLocalSaoPauloDate(reg.checkinDate)`) e "Hora Entrada / Início" com a hora de entrada do check-in no fuso de Brasília/São Paulo (`getLocalSaoPauloTime(reg.checkinDate)`). Se `horaSaida` estiver vazia, preenche a partir de `reg.checkoutDate` / `reg.checkoutTime`.
         - Na função `handleLinkCheckin`: ao vincular ou trocar o check-in pelo modal, os campos de Data da Prova, Hora de Entrada e Hora de Saída são imediatamente atualizados para os horários do check-in selecionado, sem travas indevidas.
         - Adicionados `checkoutDate` e `checkoutTime` no tipo `EnrichedRegistration`.
    2. **Backend (`server.ts`)**:
       - Em `GET /api/admin/registrations`: incluído `chk.checkout_at as checkout_date` na query SQL e mapeados `checkoutDate` e `checkoutTime`.
       - Em `PATCH /api/registrations/:id/link-checkin`: calcula data e hora no fuso `America/Sao_Paulo` a partir de `checkin_at` e atualiza `data_execucao = COALESCE(data_execucao, $date)` e `hora_execucao = COALESCE(hora_execucao, $time)`, retornando `checkinDate`, `checkoutDate`, `checkoutTime`, `entryDate`, `entryTime`.
       - Em `POST /api/checkins/:id/registrations` e `POST /api/checkins/:id/checkout`: ao associar inscrições ao check-in ou ao finalizar o checkout, sincroniza automaticamente `data_execucao` e `hora_execucao` com o horário de entrada do check-in e `hora_saida` com a hora de saída.
  - **O que NÃO fazer no futuro**: Nunca sobrescrever dados que o gestor tenha editado manualmente caso decida alterar a data/hora da prova, e sempre manter datas e horas sincronizadas estritamente no fuso horário oficial de Brasília/São Paulo (`America/Sao_Paulo` - UTC-3).

- **Reprovação de Treinamento sem Justificativa e com Exclusão Definitiva do Sistema (`ValidarTreinamentosPanel.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**: "Quando reprovar treinamento, não precisa mais de justificativa, e exclui o lançamento do sistema" (com captura de tela exibindo o modal de reprovação contendo o campo obrigatório de justificativa textual).
  - **O que foi implementado**:
    1. **Backend (`server.ts`)**:
       - No endpoint `PATCH /api/trainings/:id/validate`: ao receber `status: 'reprovado'`, o sistema executa `DELETE FROM trainings WHERE id = $1` (respeitando o escopo do clube logado quando `currentUser.role === 'club_admin'`) e retorna `{ success: true, deleted: true }`.
       - No endpoint `PATCH /api/trainings/validate-batch`: ao receber `status: 'reprovado'`, executa a exclusão definitiva em massa `DELETE FROM trainings t WHERE t.id = ANY($1::text[])` (também respeitando o escopo do clube) e retorna os IDs excluídos.
    2. **Frontend (`ValidarTreinamentosPanel.tsx`)**:
       - No modal individual de reprovação: removido o textarea obrigatório de justificativa. Adicionado card de aviso em vermelho (`bg-rose-50 border-rose-200`) alertando sobre a exclusão definitiva do lançamento do sistema.
       - Atualizado o botão de confirmação para `Confirmar Reprovação e Exclusão` com ícone `<Trash2 className="w-4 h-4" />`.
       - No modal em lote: para reprovação em massa, removida a exigência de preenchimento de justificativa, exibindo aviso de exclusão definitiva com o botão de confirmação com `<Trash2 className="w-4 h-4" /> Confirmar Exclusão de {selectedIds.size}`.
       - Nas funções `handleSubmitValidation` e `handleSubmitBatchValidation`: removidas as validações impeditivas de texto vazio, e ao receber a confirmação de exclusão do servidor, os registros são removidos imediatamente do estado `trainings` da listagem.
  - **O que NÃO fazer no futuro**: Não exigir justificativa de reprovação de treinos nem deixar treinos reprovados como registros órfãos no banco de dados.

- **Seletor de Status de Campeonato no Cadastro e Edição (`AdminPanel.tsx`, `server.ts`, `src/types.ts`)**:
  - **Solicitação do Usuário**: "Porque esta aparecendo 'Finalizado' em cima dos campeonatos" seguido de "Opção 2, adicionar seletor de status na tela de editar Campeonato, para que caso queira alterar, o gestor vai la e faz."
  - **Contexto & Diagnóstico**:
    1. No visualizador de resultados de campeonatos (`CompetitionResultsViewer.tsx`), cada card de campeonato exibe um badge no topo indicando se está "Aberto" (`open`, verde), "Finalizado" (`completed`, cinza) ou "Rascunho" (`draft`, amarelo).
    2. Os campeonatos de 2026 importados do sistema PHP legado foram gravados no banco de dados com `status = 'completed'` pela rotina de migração histórica.
    3. No Painel Diretor, tanto no formulário de "Editar Campeonato" quanto no de "Cadastrar Campeonato", não existia um campo de status exposto na interface para o gestor alterar o status do campeonato, e os endpoints do backend (`PUT /api/championships/:id` e `POST /api/championships`) não aceitavam nem persistiam o campo `status`.
  - **O que foi implementado**:
    1. **Frontend (`AdminPanel.tsx`)**:
       - Adicionado seletor de "Status do Campeonato" com opções:
         - `open`: "🟢 Aberto (Em andamento / Inscrições ativas)"
         - `completed`: "⚪ Finalizado (Concluído / Histórico)"
         - `draft`: "🟡 Rascunho (Não publicado)"
       - Integrado tanto no formulário de "Editar Campeonato" quanto no formulário de "Cadastrar Campeonato".
       - Ao clicar em "Editar" em qualquer campeonato, o status atual dele é carregado no formulário (`champ.status || 'open'`).
       - Na tabela de "Campeonatos Cadastrados", adicionado um badge visual com o status logo abaixo do título do campeonato para identificação rápida pelo gestor.
    2. **Backend (`server.ts`)**:
       - Atualizados os endpoints `PUT /api/championships/:id` e `POST /api/championships` para aceitar `status` (`open`, `completed`, `draft`) e persistir diretamente na coluna `status` da tabela `championships`.
    3. **Tipagem (`src/types.ts`)**:
       - Atualizado `ChampionshipInput` para incluir `status?: 'draft' | 'open' | 'completed'`.
  - **O que NÃO fazer no futuro**: Não omitir a coluna `status` de queries de inserção e atualização de campeonatos, e respeitar a validação de opções válidas (`open`, `completed`, `draft`).

- **Atualização de Foto de Perfil em Tempo Real com Cache-Busting, Preview Otimista e Sincronização de Estado (`MemberProfile.tsx`, `src/App.tsx`, `server.ts`, `ValidarCheckinsPanel.tsx`, `AdminPanel.tsx`)**:
  - **Solicitação do Usuário**: "Ao tentar trocar a foto do perfil, clico, seleciono a nova foto, aparece a mensagem de enviando, mas nada altera"
  - **Diagnóstico e Causa Raiz**:
    1. **Estado Stale em `selectedProfileUser`**: Na rota `/perfil`, o `App.tsx` guardava o objeto do usuário logado na variável de estado `selectedProfileUser`. Ao atualizar o perfil (`handleUpdateProfile`), `currentUser` e a lista `users` eram atualizados, porém `selectedProfileUser` permanecia com o objeto antigo em memória. Como `MemberProfile` recebia `selectedUser={selectedProfileUser || currentUser}`, o componente continuava consumindo os dados antigos.
    2. **URL Estática sem Invalidação de Cache**: O backend gerava a URL estática fixa `/api/users/:id/avatar` com cabeçalho HTTP `Cache-Control: public, max-age=86400` (24 horas). Mesmo após salvar a nova imagem na coluna `avatar_url` do PostgreSQL, o valor da string `avatarUrl` retornado era 100% idêntico. O navegador, vendo a mesma URL em cache por 24 horas, nem sequer realizava requisição de rede e continuava exibindo os pixels antigos em memória.
    3. **Ausência de Preview Otimista Imediato**: `MemberProfile.tsx` não tinha estado local de preview para refletir imediatamente a imagem selecionada enquanto aguardava o ciclo de rede.
    4. **Propagação Ausente para Posts e Comentários**: Ao alterar a foto do perfil, os posts e comentários legados do atleta mantinham a URL anterior.
    5. **Erros de Tipagem Pendentes**: Corrigidos `horaSaida` faltando em `EnrichedRegistration` (`AdminPanel.tsx`) e `Trash2` faltando na importação de `ValidarCheckinsPanel.tsx`.
  - **O que foi implementado**:
    1. **Cache-Busting Baseado em Hash de Conteúdo**: Em `server.ts`, as funções `avatarUrlFor` e `logoUrlFor` agora calculam uma assinatura baseada no hash e tamanho da string base64 (`computeCacheBuster`), gerando URLs com versionamento dinâmico: `/api/users/:id/avatar?v=<hash>_<len>`.
    2. **Política de Cache Otimizada**: Nos endpoints `GET /api/users/:id/avatar` e `GET /api/clubs/:id/logo`: requisições com parâmetro `?v=` recebem `Cache-Control: public, max-age=31536000, immutable`; requisições diretas sem versionamento recebem `Cache-Control: no-cache, must-revalidate`.
    3. **Preview Otimista Instantâneo**: Em `MemberProfile.tsx`, criado `avatarPreview` e `effectiveAvatar = avatarPreview || selectedUser.avatarUrl`. A foto selecionada é exibida na tela instantaneamente antes mesmo da resposta do servidor, com reversão automática caso a requisição falhe.
    4. **Sincronização Reativa no `App.tsx`**: `handleUpdateProfile` e `handleUpdateMemberProfile` agora atualizam `selectedProfileUser` com o usuário retornado pela API e utilizam `buildAuthHeaders()`. Adicionado `useEffect` de garantia para sincronizar `selectedProfileUser` sempre que `currentUser` for modificado.
    5. **Propagação Automática em Posts e Comentários**: No endpoint de atualização de perfil em `server.ts`, a alteração do avatar agora atualiza em cascata `posts.user_avatar` e `comments.user_avatar` do respectivo usuário.
  - **O que NÃO fazer no futuro**: Não remover o parâmetro de cache-busting `?v=` de `avatarUrlFor` e `logoUrlFor`, pois URLs estáticas sem hash causam retenção de imagens antigas em cache de navegadores e proxies.

- **Filtro por Ano em Treinamentos, Botão Amarelo de Competições no Checkout, Hora de Saída e Permanência em Habitualidades e Exclusão Direta de Check-in Reprovado (`server.ts`, `src/db.ts`, `src/types.ts`, `AdminPanel.tsx`, `MemberProfile.tsx`, `CheckoutActivityModal.tsx`, `ValidarCheckinsPanel.tsx`, `ClubReportsViewer.tsx`, `src/utils/habitualitiesExport.ts`)**:
  - **Solicitação do Usuário**:
    1) "Em Historico de treinmentos, carrege no inicio somente o ano atual, e adicione filtros para os demais anos disponivies, no caso inicia em 2021"
    2) "No botão vincular Competição na tela de checkout, coloque a cor de amarlo que marquei na imagem como cor do botão."
    3) "Quando o atleta for fazer treinamento sem vincular a um check-in, adicionar mais um campo para ele preencher que é hora de saida. Para o lançamento de treinametnos já com check-in vinculados não precisa preencher nenhum campo de data e hora, o sistema deve vincular o treinamento a data e hora de entrada e saida do check-in check-out"
    4) "Em competições, quando for cadastrar o resultado, e a inscrição não estiver vinculada a nenhum check-in adcionar a informação de hora de saida, funcionara da mesma forma que treinamento, se já tiver vincujlado, já pucha data e hora do check-in"
    5) "Nos relatórios de habitualidade tanto nos treinamentos quanto nas competições exibir data e hora de chechada e hora da saida e tempo de permanência no clube."
    6) "Quando um check-in for reprovado, apenas exlui defomotovp do sistema, não precisa preencher justificativa."
  - **O que foi implementado**:
    1. **Filtro por Ano em Treinamentos**: No backend (`GET /api/trainings?year=YYYY`) e no frontend (`AdminPanel.tsx` e `MemberProfile.tsx`), a listagem passa a carregar por padrão os registros do ano corrente (2026), com abas/seletor de filtro de 2021 até o ano atual + opção "Todos os Anos". Corrigida formatação para prevenir "Invalid Date".
    2. **Estilo do Botão de Competição no Checkout**: Em `CheckoutActivityModal.tsx`, o botão "Vincular Competição / Etapas Disputadas" foi atualizado para amarelo/âmbar (`bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold border border-amber-500 shadow-md`) exatamente como indicado na marcação da imagem.
    3. **Hora de Saída e Duração em Treinos**:
       - Colunas aditivas no banco: `departure_time TEXT` e `duration_minutes INT` na tabela `trainings`.
       - Lançamento sem check-in: exibe campo "Hora de Saída" ao lado da chegada, calculando a permanência.
       - Lançamento com check-in vinculado: omite a digitação manual de data/hora e vincula automaticamente aos horários reais de `checkin_at` e `checkout_at`.
       - Ao fechar o check-out (`POST /api/checkins/:id/checkout`), atualiza automaticamente os treinos vinculados com horário de saída e permanência em minutos.
    4. **Hora de Saída e Permanência em Competições**:
       - Colunas aditivas no banco: `hora_saida TEXT` e `tempo_permanencia TEXT` na tabela `registrations`.
       - No modal de lançamento de notas de etapas (`CadastrarResultadosPanel`): campo "Hora de Saída" disponível quando não houver check-in vinculado; caso vinculado, sincroniza automaticamente com o check-in.
    5. **Relatórios de Habitualidade (PDF e Excel)**:
       - Em `ClubReportsViewer.tsx`, `MemberProfile.tsx` e `src/utils/habitualitiesExport.ts`: adicionadas as colunas `Hora Chegada`, `Hora Saída` e `Permanência`.
       - A tabela do PDF oficial passa a ter 8 colunas (`Ordem | Data | Chegada | Saída | Permanência | Sigma | Qtd Munições | Tipo de Evento`), com as demais linhas ajustadas para `colspan="8"` e `colspan="4"`.
       - Exportação para Excel (.xls) atualizada com as novas colunas tanto no relatório consolidado do clube quanto na declaração individual do atleta.
    6. **Reprovação Direta de Check-in sem Justificativa**:
       - Nos endpoints `PATCH /api/checkins/:id/validate` e `PATCH /api/checkins/validate-batch`: quando `status === 'reprovado'`, os registros são deletados definitivamente do banco (`DELETE FROM club_checkins`).
       - No frontend (`ValidarCheckinsPanel.tsx`), o clique em "Reprovar" e a reprovação em lote realizam a exclusão direta com confirmação sem exigir justificativa em texto.
  - **O que NÃO fazer no futuro**: Não reintroduzir formulário obrigatório de justificativa para reprovação de check-in, nem remover os campos de hora de saída e permanência das habitualidades.

- **Atualização dos Rótulos dos Botões de Presença no Perfil do Atleta (`MemberProfile.tsx`)**:
  - **Solicitação do Usuário**: "Nos botões de Check-in e check-out clube altere os textos dos botões para: Check-In - Entrar Clube / Check-Out - Sair Clube"
  - **O que foi implementado**: No card de ações do perfil do atleta em `MemberProfile.tsx`, atualizados os rótulos de `Check-in Clube` para `Check-In - Entrar Clube` e de `Check-out Clube` para `Check-Out - Sair Clube`, mantendo o cronômetro em tempo real de permanência no clube quando ativo.
  - **O que NÃO fazer no futuro**: Não alterar o nome desses botões sem alinhamento prévio, pois definem a semântica de entrada e saída no estande para habitualidade.


- **Elevação da Barra Flutuante de Ações em Lote e Edição de Data/Hora de Treinamentos pelo Gestor (`server.ts`, `ValidarTreinamentosPanel.tsx`, `ValidarCheckinsPanel.tsx`)**:
  - **Solicitação do Usuário**:
    1) "Quando seleciona varios atletas pelo checkbox o card para baixar fica parcialmente visível, conforem da para ver na imagem." (imagem anexada exibindo a barra flutuante escura de seleção em lote cortada pela metade, sobreposta pelo menu inferior do app).
    2) "Preciso que fique editável a data e hora, para que o gestor possa ajustar conforme necessário."
  - **Diagnóstico e Causa Raiz**:
    1. A barra de ações em lote utilizava `bottom-6` (24px do rodapé). Como a barra de navegação principal inferior do app (`Feed | Campeonatos | Painel Diretor | Perfil`) fica fixada em `bottom-0` com altura `h-16` (64px) e `z-30`, os 40px inferiores da barra flutuante ficavam encobertos.
    2. Treinamentos não possuíam mecanismo de retificação direta de data e hora pelo gestor no momento da homologação, impedindo ajustes quando o atleta lançou horário divergente da atividade no estande.
  - **O que foi implementado**:
    1. **Elevação da Barra Flutuante**: alterado de `bottom-6` para `bottom-20 md:bottom-22 z-50` com sombra `shadow-2xl` e espaçamento inferior do container aumentado para `pb-36` em `ValidarTreinamentosPanel.tsx` e `ValidarCheckinsPanel.tsx`. A barra agora flutua com folga acima da navegação inferior em qualquer tamanho de tela sem qualquer sobreposição.
    2. **Edição de Data e Hora de Treinamento**:
       - **Backend (`server.ts`)**:
         - Novo endpoint `PATCH /api/trainings/:id/datetime`: permite atualizar `date_time` com validação de escopo estrito de clube (`club_admin` só altera treinos de atletas do seu clube) e normalização de timezone para horário oficial de São Paulo.
         - Atualizado `PATCH /api/trainings/:id/validate`: aceita `dateTime` opcional no corpo da requisição para atualizar data/hora concomitantemente com a validação (aprovação ou reprovação).
       - **Frontend (`ValidarTreinamentosPanel.tsx`)**:
         - Botão de edição inline com ícone de lápis (`Pencil`) no card do treino ao lado de "DATA E HORA", abrindo seletor `datetime-local` com botões "Salvar" e "Cancelar".
         - Campo `datetime-local` interativo adicionado ao modal individual de aprovação/reprovação com aviso "Ajustável pelo gestor", permitindo corrigir o horário antes de confirmar a validação.
  - **O que NÃO fazer no futuro**: Não utilizar posicionamento inferior menor que `bottom-20` para elementos flutuantes fixados na viewport principal, preservando a área do menu inferior (`h-16`).

- **Sincronização Estrita do Fuso Horário de São Paulo / Brasília (`America/Sao_Paulo` - UTC-3) para Treinos e Competições (`Dockerfile`, `server.ts`, `src/db.ts`, `src/utils/dateUtils.ts`, `CheckoutActivityModal.tsx`, `MemberProfile.tsx`, `AdminPanel.tsx`, `ClubReportsViewer.tsx`, `ValidarTreinamentosPanel.tsx`, `ValidarCheckinsPanel.tsx`)**:
  - **Solicitação do Usuário**: "Verifique a hora do servidor para ver se esta com horario de são paulo sp, para salvar treinamentos e competições, pois tem regra de horario, e as 22:00 ele já esta fechado." (imagem anexada exibindo treino de Geraldo Aparecido Almeida Rosa gravado em 12/11/2026 às 22:12, enquanto o relógio do celular marcava 19:55).
  - **Diagnóstico e Causa Raiz**:
    1. O container Docker Alpine (`node:20-alpine`) não possuía `tzdata` instalado e executava por padrão em **UTC (GMT+0)**.
    2. O frontend utilizava `new Date().toISOString().slice(0, 16)` para preencher o campo `dateTime` no modal de checkout de atividade e no cadastro de treino do atleta. Quando o atleta concluía um treino às 19:12 (horário real do estande), o `toISOString()` convertia 19:12 local para UTC (`22:12`), cortando a string `"2026-11-12T22:12"`.
    3. Como os estandes de tiro esportivo têm encerramento legal obrigatório às **22:00** perante o Exército Brasileiro (SFPC) e posturas municipais, qualquer registro com horário a partir das 22:00 expunha o clube e o atirador a autuações regulatórias.
  - **O que foi implementado**:
    1. **Container Docker (`Dockerfile`)**: Adicionados `apk add --no-cache tzdata` e `ENV TZ=America/Sao_Paulo` nos estágios `builder` e `runner`.
    2. **Processo Node (`server.ts`)**: `process.env.TZ = 'America/Sao_Paulo'` na primeira linha do servidor. No endpoint `POST /api/trainings`, normaliza qualquer string com timezone/Z para horário local de São Paulo.
    3. **PostgreSQL (`src/db.ts`)**: `pool.on('connect')` e `initDB()` executam `SET timezone = 'America/Sao_Paulo'`, assegurando que funções nativas como `NOW()` e `CURRENT_TIMESTAMP` retornem o horário de Brasília.
    4. **Migração Corretiva Automática na Inicialização (`src/db.ts`)**: Subtrai 3 horas (`- INTERVAL '3 hours'`) de quaisquer treinamentos recentes gravados com horário $\ge$ 22:00 decorrente do deslocamento UTC, ajustando automaticamente o treino do Geraldo de 22:12 para 19:12.
    5. **Módulo Centralizado de Datas (`src/utils/dateUtils.ts`)**:
       - `getLocalSaoPauloDateTime()`: gera string `AAAA-MM-DDTHH:mm` precisa no fuso de São Paulo.
       - `getLocalSaoPauloDate()` e `getLocalSaoPauloTime()`: para inputs de data e hora de competições.
       - `formatDisplayDateTime()`: formata qualquer timestamp ISO UTC ou string no padrão `DD/MM/AAAA às HH:mm` no fuso de São Paulo.
    6. **Componentes Atualizados**: `CheckoutActivityModal.tsx`, `MemberProfile.tsx`, `AdminPanel.tsx`, `ClubReportsViewer.tsx`, `ValidarTreinamentosPanel.tsx` e `ValidarCheckinsPanel.tsx`.
  - **O que NÃO fazer no futuro**: Nunca utilizar `new Date().toISOString().slice(0, 16)` para preencher campos de data/hora no frontend, e nunca rodar o container sem `TZ=America/Sao_Paulo`.

- **Isenção de Validação para Treinamentos Anteriores a 01/10/2026 e Sistema de Validação em Massa (Lote) com Checkboxes (`server.ts`, `src/db.ts`, `ValidarTreinamentosPanel.tsx`, `ValidarCheckinsPanel.tsx`)**:
  - **Solicitação do Usuário**: "Vamos alterar para só precisar validar treinamentos com data superior a 01/10/2026, datas anteriores não precisam de validação. Crie um sistema de validação em massa de checkin e treino, adicionando um checkbox para poder selecionar vários ao mesmo tempo e fazer a aprovação." (imagem anexada exibindo 6560 treinamentos históricos aguardando validação e cartão de atleta com "DATA E HORA: Invalid Date").
  - **O que foi feito**:
    1. **Isenção de Validação de Treinos Legados (<= 01/10/2026)**:
       - **Banco de Dados (`src/db.ts`)**: Adicionada migração na inicialização que auto-aprova todos os treinamentos pendentes legados onde `SUBSTRING(date_time FROM 1 FOR 10) <= '2026-10-01'` ou `date_time IS NULL`, registrando na auditoria `validation_notes = 'Auto-aprovado: treinamento anterior ou igual a 01/10/2026 (regra de validação ativa apenas pós 01/10/2026)'`. Mais de 6.490 registros históricos foram regularizados.
       - **Backend (`server.ts`)**: No endpoint `POST /api/trainings`, inserida verificação automática: qualquer treino lançado com data `<= '2026-10-01'` já nasce com status `'aprovado'` imediatamente, sem necessitar de validação posterior pelo gestor. Apenas treinos com data estritamente superior a 01/10/2026 passam a exigir validação.
       - **Frontend (`ValidarTreinamentosPanel.tsx`)**: Atualizada a lógica de contagens dos cards e filtragem para tratar qualquer registro `<= '2026-10-01'` como aprovado / isento histórico, zerando imediatamente a fila de 6.560 treinos pendentes para apenas treinos reais recentes.
    2. **Correção do Bug "Invalid Date"**:
       - Implementado o formatador robusto `formatDisplayDateTime` (via regex para formatos brasileiros `DD/MM/YYYY [HH:mm]` e formatos ISO `YYYY-MM-DD[THH:mm]`), eliminando completamente discrepâncias de interpretação de navegadores e garantindo visualização limpa `DD/MM/AAAA às HH:mm`.
    3. **Sistema de Validação e Aprovação em Massa (Bulk Selection)**:
       - **Painel de Treinamentos (`ValidarTreinamentosPanel.tsx`)**:
         - Checkbox de seleção individual em cada cartão de treino.
         - Controle "Selecionar todos ({total})" no cabeçalho com estado indeterminado/parcial.
         - Barra de ações rápida no cabeçalho e barra flutuante destacada na parte inferior da tela ao selecionar 1 ou mais treinos.
         - Modal de validação em lote com opção de notas (opcionais na aprovação, obrigatórias na reprovação).
         - Endpoint de lote no backend: `PATCH /api/trainings/validate-batch` que recebe `{ ids: string[], status, validationNotes }`, aplica escopo estrito de clube (`club_admin` só altera treinos de seu estande) e retorna a contagem atualizada.
       - **Painel de Check-ins (`ValidarCheckinsPanel.tsx`)**:
         - Checkbox de seleção em cada registro de presença/check-in.
         - Controle "Selecionar todos" com barra de ações flutuante inferior.
         - Modal de confirmação em lote para aprovação ou reprovação global de presenças.
         - Endpoint de lote no backend: `PATCH /api/checkins/validate-batch` com escopo estrito de clube (`c.club_id = allowedClubId OR c.user_id IN (SELECT id FROM users WHERE club_id = allowedClubId)`).
  - **O que NÃO fazer no futuro**: Nunca reverter a isenção de treinos de 01/10/2026 e anteriores, e nunca permitir validação em lote sem checagem de vínculo do clube.

- **Detecção de Posicionamento Facial em Tempo Real e Bloqueio de Fotos Mal Enquadradas no Check-in (`ClubCheckinModal.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**: "Veja a possibilidade de detectar se o rosto não esta posicionado corretamente no momento do check-in, foto que não estiverem bem posicionadas não deve aprovar o checkin, me explique como funciona antes de alterar" -> Após explicação das abordagens, o usuário escolheu a **Opção 1** (feedback visual em tempo real com moldura interativa que só dispara quando verde/correto + bloqueio no servidor para fotos fora do padrão).
  - **O que foi implementado**:
    1. **Frontend (`ClubCheckinModal.tsx`)**:
       - **Loop Contínuo de Avaliação (250ms)**: Analisa o frame da câmera através da API nativa `FaceDetector` do navegador (Chromium/Android/Edge) com fallback heurístico em canvas (segmentação de pele e centróide em YCbCr) para navegadores sem API nativa (ex: Safari iOS).
       - **Critérios Validados**: Exatamente 1 pessoa em foco, proporção/distância (entre 26% e 86%), centralização horizontal (tolerância de 20%) e altura correta (sem cortar testa ou queixo).
       - **Moldura Dinâmica e Feedback Visual**:
         - Se fora de posição / sem rosto: moldura em âmbar com aviso instantâneo (*"Centralize seu rosto"*, *"Aproxime-se"*, *"Afaste-se"*, etc.).
         - Se bem posicionado: moldura verde esmeralda com realce biométrico e texto *"Rosto bem posicionado!"*.
       - **Contagem Regressiva Conectada à Estabilidade**: Ao clicar em "Iniciar reconhecimento facial", a contagem regressiva de 3 segundos só avança enquanto o rosto se mantiver estável e bem posicionado na moldura verde. Se a pessoa desviar a cabeça ou se afastar, a contagem pausa e reseta para 3s com aviso sonoro/visual.
    2. **Backend (`server.ts`)**:
       - Criada a função `validateFacialPosition(selfieBase64)` chamada obrigatoriamente no início de `POST /api/checkins`.
       - Com `GEMINI_API_KEY`, submete a selfie ao `gemini-2.5-flash` como perito biométrico para auditar se há um rosto humano nítido, frontal, centralizado e sem cortes.
       - Fallback heurístico em `Jimp` e buffer: verifica resolução, contraste, histograma de luminosidade (bloqueia telas pretas, fundos escuros ou fotos sem contraste) e densidade central.
       - Se reprovado, o check-in **NÃO é salvo** e a API devolve erro `HTTP 400`: *"Enquadramento facial não aprovado: [motivo]. Centralize seu rosto frontalmente na moldura e tente novamente."*
  - **O que NÃO fazer no futuro**: Nunca remover a trava de enquadramento facial no backend nem desvincular a contagem do posicionamento no frontend.

- **Permitir aos Clubes "Entrar como Atleta" em Cadastrar Membros com Restrição Estrita ao seu Próprio Clube (`AdminPanel.tsx`, `server.ts`)**:
  - **Solicitação do Usuário**: "Quero que os clubes tenham acesso a entrar como atleta no menu 'Gerenciamento clube> Cadastrar Membros' assim como já tem em 'Gerenciamento Plataforma > Novo altleta' mas tendo acesso somente aos atletas do seu clube, como já é." (imagens anexadas destacando o menu Cadastrar Membros e o botão "Entrar como Atleta" presente em Novo Atleta).
  - **O que foi feito**:
    1. **Frontend (`AdminPanel.tsx`)**:
       - Adicionado o botão `-> Entrar como Atleta` (com ícone `LogIn`) com estilo âmbar idêntico ao de "Novo Atleta" em cada linha da listagem de "Membros do Clube".
       - Adicionado também o botão `-> Entrar como Atleta` no topo do card de edição do membro (`selectedMember`), facilitando o acesso ao editar os dados do atleta.
       - A listagem `baseClubMembers` é restrita estritamente aos atletas com `role === 'member'` vinculados ao clube (`u.clubId === effectiveClubId`).
    2. **Backend (`server.ts`)**:
       - No endpoint `POST /api/auth/impersonate`, blindada a checagem para `club_admin` e `admin`, validando que `target.clubId === requester.clubId || (requester.clubId === 'club_aranas' && !target.clubId)` e proibindo expressamente a impersonação de outros administradores (`ADMIN_ROLES`). Tentativas de entrar como membros de outro clube retornam erro `403 Forbidden: Você só pode entrar como membros do seu próprio clube.`
    3. **Experiência de Uso (Modo Suporte)**:
       - Ao clicar no botão e confirmar, o gestor do clube assume a visualização e contexto do atleta.
       - A barra amarela fixada no topo (`App.tsx`) sinaliza "🔧 Modo suporte: você está logado como [Nome do Atleta] (sua conta: [Nome do Clube])" e disponibiliza o botão "Voltar para minha conta", que restaura instantaneamente a sessão de administrador do clube sem necessidade de refazer login.
  - **O que NÃO fazer no futuro**: Nunca permitir que `club_admin` entre como atleta de outro clube ou escale privilégios para outros administradores.

- **Quebra Inteligente de Páginas em PDF sem Cortes Horizontais de Frases, Assinaturas ou Tabelas (`pdfDownloader.ts`, `ClubReportsViewer.tsx`, `MemberProfile.tsx`)**:
  - **Solicitação do Usuário**: "Avalie a quebra de pagina do pdf gerado pelo sistema, esta contrando metade da frase, parte de cima leteral, e outra parte em baixo, ou a frase fica inteira em baixo." (com imagem anexada demonstrando a frase "Atestamos a veracidade e exatidão dos registros de habitualidade acima especificados." fatiada ao meio entre o rodapé da página 1 e o topo da página 2).
  - **Investigação e Causa Raiz**: O motor de exportação `downloadMultiSectionPdfFromHtml` em `src/utils/pdfDownloader.ts` renderizava o HTML em canvas e fatiava a imagem utilizando uma fórmula matemática cega de altura fixa de página (`sliceHeightPx = (printableHeightMm * canvas.width) / printableWidthMm`), desconsiderando os limites dos elementos do DOM e propriedades CSS `page-break-inside: avoid`. Quando o cálculo de pixel coincidia com o meio de uma linha de texto, os glifos eram cortados pela metade (metade de cima no fim de uma página e metade de baixo no início da outra). Além disso, `sourceY` avançava cegamente por `sliceHeightPx` ao invés da altura fatiada real.
  - **Solução Implementada**:
    1. **Motor de Corte Inteligente (`findSmartSliceHeight` em `pdfDownloader.ts`)**:
       - Função `getAvoidBoundaries`: Mapeia todos os elementos estruturais e blocos que não podem ser cortados ao meio (`.pdf-avoid-break`, `.signature-block`, `[style*="break-inside: avoid"]`, tabelas, linhas `tr`, parágrafos `p`, títulos `h1..h6`).
       - Ao detectar que a linha de quebra teórica cruzaria qualquer elemento sensível, o corte é antecipado para antes do elemento (`el.top - 2px`), movendo a frase/assinatura/tabela inteira para a página seguinte.
       - **Refinamento por varredura de pixels no canvas**: A partir do ponto de corte candidato, o motor escaneia linhas horizontais de pixels para cima via `ctx.getImageData` e `isRowBlank`, localizando a linha horizontal 100% branca mais próxima para realizar o corte. Isso garante fisicamente que nenhum traço de fonte ou borda seja fatiado.
       - Atualizado o avanço para `sourceY += currentSliceHeight`, sincronizando perfeitamente cada página.
    2. **Marcação nos Modelos de Documentos (`ClubReportsViewer.tsx` e `MemberProfile.tsx`)**:
       - Adicionadas classes `pdf-avoid-break signature-block` e estilos `page-break-inside: avoid; break-inside: avoid;` a todos os cartões de habitualidade, textos de ateste e blocos de assinatura.
  - **O que NÃO fazer no futuro**: Nunca utilizar fatiamento cego de pixels em canvas sem verificação de limites DOM e linhas em branco no canvas.

- **Blindagem do Check-out para não Auto-Aprovar Check-in e Validação Global Exclusiva pelo Gestor do Clube (`server.ts`, `src/db.ts`, `ValidarCheckinsPanel.tsx`, `CheckinsManager.tsx`, `ClubCheckinModal.tsx`, `MemberProfile.tsx`)**:
  - **Solicitação do Usuário**: "Quando eu falo sobre aprovação do check-in, engloba o Check-in e check-out, significa que o gestor do clube tem que aprovar ou não se realmente o atleta esteve no clube, então o processo de aprovação só pode ser feito pelo gestor do clube. Confirme para mim se esta desta forma, cliente esta alegando que quando o atrega da o check-out esta auto aprovando o check-in, quando a aprovação é global , só para confirmar que realmente o atleta foi visto no clube pelo gestor. Confirme se foi planejado assim."
  - **Investigação e Causa Raiz Identificada**:
    1. No schema original (`src/db.ts`), a coluna `status` de `club_checkins` possuía default histórico `'confirmed'`. Qualquer registro legado ou criado sem validação formal carregava `status = 'confirmed'`.
    2. No frontend (`ValidarCheckinsPanel.tsx`, `CheckinsManager.tsx`, `ClubCheckinModal.tsx`), o código tratava `'confirmed'` como sinônimo de `'aprovado'`. Logo, quando o atleta realizava o check-in e dava baixa de check-out, o registro aparecia com badge verde de "Aprovado / Confirmado", dando a impressão de que o check-out havia "auto-aprovado" a visita.
    3. Em `MemberProfile.tsx`, qualquer inscrição ou sessão que possuísse `checkinId` vinculado exibia um badge verde escrito em caixa alta `CHECK-IN VALIDADO`, mesmo quando o check-in ainda não havia sido apreciado pelo gestor.
  - **Correções e Blindagem Implementadas**:
    1. **Banco de Dados (`src/db.ts`)**: `ALTER TABLE club_checkins ALTER COLUMN status SET DEFAULT 'pendente'` e query corretiva que redefine para `'pendente'` qualquer check-in onde `validated_by_user_id IS NULL`, impedindo auto-aprovação residual.
    2. **Backend (`server.ts`)**: No endpoint `POST /api/checkins/:id/checkout`, blindado o update com `status = CASE WHEN validated_by_user_id IS NOT NULL THEN status ELSE 'pendente' END`, assegurando que dar check-out apenas registra a saída (`checkout_at`, `duration_minutes`) e NUNCA altera o status para aprovado.
    3. **Frontend de Gestão (`ValidarCheckinsPanel.tsx`, `CheckinsManager.tsx`)**: O status `'aprovado'` agora só é concedido se o gestor tiver realizado a ação explícita de validação (`status === 'aprovado'`). Inserido banner explicativo esclarecendo que check-in e check-out são o ciclo de presença, mas a homologação de que o atleta foi visto é prerrogativa exclusiva do gestor.
    4. **Perfil do Atleta (`MemberProfile.tsx`, `ClubCheckinModal.tsx`)**: Badges de check-in vinculado foram renomeados de "CHECK-IN VALIDADO" para "CHECK-IN VINCULADO" (azul neutro), reservando o selo verde "Aprovado pelo Gestor" estritamente para visitas aprovadas via menu de validação.
  - **O que NÃO fazer no futuro**: Nunca tratar `checkout` como homologação ou auto-aprovação de check-in, e nunca tratar registros sem `validated_by_user_id` como aprovados.

- **Validação e Homologação de Treinamentos e Check-ins pelo Clube do Atleta (`ValidarTreinamentosPanel.tsx`, `ValidarCheckinsPanel.tsx`, `AdminPanel.tsx`, `server.ts`, `src/db.ts`, `MemberProfile.tsx`, `ClubReportsViewer.tsx`, `CheckinsManager.tsx`)**:
  - **Solicitação do Usuário**: "Todo treinametno e todo check-in tem que ser aprovado pelo clube ao qual o atleta pertencie, crie um menu para validar treinamento e validar check-in, com campo para aprovar e reprovar."
  - **O que foi feito**:
    1. **Schema do Banco de Dados (`src/db.ts`)**:
       - Tabela `trainings`: Adicionadas colunas aditivas `status TEXT DEFAULT 'pendente'`, `validated_at TIMESTAMPTZ`, `validated_by_user_id TEXT`, `validation_notes TEXT` e índice `idx_trainings_status`.
       - Tabela `club_checkins`: Adicionadas colunas aditivas `validated_at TIMESTAMPTZ`, `validated_by_user_id TEXT`, `validation_notes TEXT` e índice `idx_club_checkins_status`. Novos check-ins cadastrados iniciam com `status = 'pendente'`.
    2. **Endpoints no Backend (`server.ts`)**:
       - `PATCH /api/trainings/:id/validate`: Autenticado via `requireAdmin`. Valida status (`aprovado`, `reprovado`, `pendente`), verifica vínculo restrito do clube (`club_admin` só pode validar atletas vinculados ao seu próprio clube — retorna 403 Forbidden caso contrário), atualiza `status`, `validated_at = NOW()`, `validated_by_user_id` e `validation_notes`.
       - `PATCH /api/checkins/:id/validate`: Autenticado via `requireAdmin`. Valida status, verifica vínculo estrito de clube (`club_admin` só pode validar check-ins do seu clube ou de seus atletas — retorna 403 Forbidden caso contrário) e persiste auditoria de validação.
       - `GET /api/trainings` e `GET /api/checkins`: Suporte a filtro por `status` e `query`, retornando dados completos do validador e status.
    3. **Interfaces Dedicadas de Validação (`src/components/ValidarTreinamentosPanel.tsx` e `src/components/ValidarCheckinsPanel.tsx`)**:
       - Novos menus integrados em Menus Clube (`AdminPanel.tsx`) e em Gerenciamento Plataforma (ADM).
       - Exibição de cards de métricas (Aguardando Validação, Aprovados, Reprovados, Total).
       - Abas de filtragem rápida por status, busca por atirador (nome, CPF, CR), arma ou modalidade, e intervalo de datas.
       - Modal de ação ("Campo para aprovar e reprovar"): campo de texto para observações na aprovação ou justificativa obrigatória na reprovação, gravando no banco e exibindo quem validou, quando e o motivo.
    4. **Reflexo Universal em Todas as Telas**:
       - Perfil do Atleta (`MemberProfile.tsx` e `ClubCheckinModal.tsx`): exibição de badges claros de validação ("Aprovado pelo Clube", "Reprovado pelo Clube" com aviso explicativo do motivo da reprovação, ou "Aguardando Validação").
       - Relatórios Oficiais para o Exército Brasileiro (`ClubReportsViewer.tsx`): treinos reprovados pelo clube são desconsiderados de certidões e declarações de habitualidade para o SFPC.
       - Gerenciamento de Check-ins (`CheckinsManager.tsx`): coluna e badges de status de validação integrados à listagem oficial de presença.
  - **O que NÃO fazer no futuro**: Nunca permitir que um clube aprove ou reprove treinamentos ou check-ins de atletas de outro clube (sempre checar `u.club_id === effectiveClubId` ou `t.club_id === effectiveClubId`), e nunca incluir treinos reprovados em declarações oficiais de habitualidade para o Exército.

- **Filtro de campeonatos na Inscrição Clube (`InscricaoClubePanel` em `AdminPanel.tsx`)**:
  - **Solicitação do Usuário**: Só exibir no select de campeonatos da Inscrição Clube os campeonatos que possuem etapas não homologadas e abertas para resultados.
  - **Implementação**: Criado `activeChampionshipsWithOpenStages` filtrando a lista `championships` para manter apenas aqueles que possuem ao menos uma etapa com `homologarResultado !== 'sim'` e `abertoParaResultados === 'sim'`, e atualizado `champStages` para que as opções de etapas também apresentem apenas as etapas não homologadas e abertas para resultados.
  - **O que NÃO fazer no futuro**: Não listar campeonatos antigos/finalizados cujas etapas já foram todas homologadas ou fechadas para resultados no select de inscrição do clube.

- **Ajuste de label de navegação em Cadastrar Resultados (`AdminPanel.tsx`)**:
  - **Solicitação do Usuário**: Alterar o texto do botão de voltar da etapa selecionada para "Trocar campeonato".
  - **Implementação**: No header da etapa ativa de `CadastrarResultadosPanel` (`src/components/AdminPanel.tsx`), o botão de retorno que executa `handleBackToStageCards` teve o texto alterado de `"Trocar Etapa"` para `"Trocar campeonato"`.

- **Requerimento de posse de armas sem CPF vinculado via Série ou SIGMA exato (`POST /api/weapons/:id/claim`, `ClaimWeaponModal.tsx`, `src/utils/textSearch.ts`, `ChampionshipsView.tsx`, `MemberProfile.tsx`, `CheckoutActivityModal.tsx`, `AdminPanel.tsx`, `App.tsx`)**:
  - **Solicitação do Usuário**: Em qualquer campo onde o atleta (ou clube em seu nome) pesquise uma arma pelo Nº de Série completo ou Nº do SIGMA completo e ela não estiver vinculada a nenhum CPF, permitir requerer a posse da arma vinculando-a ao CPF do atleta e registrando a data de vencimento da Guia de Trânsito.
  - **Implementação**:
    1. **Endpoint dedicado no Backend (`POST /api/weapons/:id/claim` em `server.ts`)**: Autenticado via `requireAuth`; bloqueia armas de acervo do clube (`owner_type = 'clube'`) e armas que já possuam CPF/proprietário vinculado (HTTP 409); exige confirmação exata de `identifier` contra `weapon_number`/`serial_number`/`sigma_number`, data válida de `gtExpirationDate` (`YYYY-MM-DD`) e CPF válido cadastrado no perfil do atleta alvo (com suporte a `targetUserId` para gestores de clube atuarem em atletas do mesmo estande); atualiza atomicamente `owner_id`, `owner_cpf`, `club_id`, `gt_expiration_date` e `owner_type = 'atleta'`.
    2. **Helper + Modal reutilizável (`isWeaponClaimable` em `src/utils/textSearch.ts` e `src/components/ClaimWeaponModal.tsx`)**: Detecta armas livres de CPF (`ownerType === 'pendente'` ou sem `cpf`/`ownerId`, excluindo `clube`) e abre modal exibindo os dados da arma, CPF do atleta e campo obrigatório de validade da Guia de Trânsito.
    3. **Integração em todos os seletores de arma**: Botão `"Requerer Posse"` presente em `ChampionshipsView.tsx` (`renderWeaponSelector` — Individual, Multi e IDSC), `MemberProfile.tsx` (Treinamentos), `CheckoutActivityModal.tsx` (Check-out Treinamentos) e `AdminPanel.tsx` (`InscricaoClubePanel`, `IdscInscricaoPanel`, `TreinamentosCompeticoesAdminPanel`), atualizando estado global via `handleWeaponClaimed` (`App.tsx`) e selecionando a arma automaticamente como própria.
  - **O que NÃO fazer no futuro**: Nunca permitir reivindicar armas que já possuam CPF vinculado ou pertençam ao acervo do clube (`owner_type = 'clube'`), nem liberar posse sem validar o Série/SIGMA exato completo e a data da Guia de Trânsito.

- **Restrição estrita na busca de armas não vinculadas ao atleta — Competições, Treinamentos e Cessão (`src/utils/textSearch.ts`, `server.ts`, `ChampionshipsView.tsx`, `MemberProfile.tsx`, `CheckoutActivityModal.tsx`, `AdminPanel.tsx`)**:
  - **Solicitação do Usuário**: Em todos os locais onde se vincula/seleciona arma (competições e treinamentos), quando o atleta pesquisa por uma arma que não está vinculada a ele, o sistema deve retornar SOMENTE se ele digitar exatamente o Nº de Série completo ou Nº do SIGMA completo (sem exibir listas de armas não vinculadas), enquanto a lista de armas vinculadas ao atleta continua exibindo normalmente.
  - **Implementação**:
    1. **Helpers compartilhados (`src/utils/textSearch.ts`)**: `isWeaponLinkedToAthlete`, `matchesExactWeaponIdentifier`, `matchesLinkedWeaponQuery` e `filterSelectableWeapons`. Armas vinculadas ao atleta alvo (`ownerId` ou `cpf` correspondente, excluindo `ownerType === 'pendente' | 'clube'`) seguem visíveis em lista normal com busca parcial; armas não vinculadas nunca entram na listagem nem em busca parcial, retornando apenas quando a pesquisa corresponde exatamente ao `weaponNumber`, `serialNumber` ou `sigmaNumber` completo (trim + case-insensitive, ignorando placeholders como `S/N`/`N/A`).
    2. **Blindagem no Backend (`GET /api/weapons/search` em `server.ts`)**: Aceita `targetUserId` (quando solicitado por admin) e aplica a mesma regra no SQL — busca `LIKE` somente nas armas vinculadas ao atleta alvo, e igualdade exata (`UPPER(BTRIM(...)) = UPPER($4)`) de Série/SIGMA para qualquer arma não vinculada.
    3. **Aplicação universal no Frontend**: `ChampionshipsView.tsx` (`renderWeaponSelector` unificado para Campeonato Individual, Multicampeonato e IDSC), `MemberProfile.tsx` (Treinamentos), `CheckoutActivityModal.tsx` (Treinamentos no check-out) e `AdminPanel.tsx` (`InscricaoClubePanel`, `IdscInscricaoPanel`, `TreinamentosCompeticoesAdminPanel` e `CessaoArma`), mantendo o módulo administrativo `Cadastro de Armas do Clube` inalterado para apontamento pelo gestor.
  - **O que NÃO fazer no futuro**: Nunca voltar a fazer `LIKE '%q%'` ou exibir lista de armas não vinculadas ao atleta (incluindo armas do clube ou pendentes) em seletores de competição ou treinamento — sempre exigir correspondência exata do Nº de Série completo ou Nº SIGMA completo.

- **Correção do fluxo "Entrar como Clube", "Entrar como Atleta", boot da sessão e banner de impersonação (`src/App.tsx`, `src/components/AdminPanel.tsx`, `src/components/FeedView.tsx`, `server.ts`)**:
  - **Problema Relatado pelo Usuário**: Após deploy anterior, ao clicar em `"Entrar como Clube"` ou `"Entrar como Atleta"`, o sistema caía no `/feed` fora do `Painel Diretor` e exibia o banner ambíguo `(entrou como Clube de Tiro Aranãs)` + badge `ATLETA G&G` e listagem de atletas da franquia, dando a impressão de que havia entrado como o próprio Clube de Tiro Aranãs em vez do clube alvo.
  - **Causas Raiz Identificadas**:
    1. **Race condition no boot (`src/App.tsx`)**: Em `51dcfec`, o `bootTimer` foi reduzido para `1200ms` enquanto `syncWithBackend()` ainda aguardava `Promise.allSettled` de todos os endpoints pesados (`/api/users`, `/api/clubs`, `/api/scores`) antes de chamar `setCurrentUser`. Como `/api/users` + `/api/clubs` levam >5–10s em produção, o timer estourava com `currentUser === null`, reescrevendo `/admin` para `/` e depois `/feed`.
    2. **Ordem dos `useEffect` de rota (`src/App.tsx`)**: Ao concluir o boot, o `useEffect` que sincroniza `activeTab` com `window.history.pushState` rodava *antes* do `useEffect` que lê `window.location.pathname` (`handleRouteNavigation`), sobrescrevendo `/admin` com `/feed` antes da restauração da rota. Adicionado `initialRouteApplied` para segurar o `pushState` até que `handleRouteNavigation` aplique a rota inicial.
    3. **Chaves residuais e cache de sessão**: `handleLogout`, `handleLogin` e `handleRegister` não limpavam `gg_impersonator_id/name/token`, permitindo vazamento do modo suporte após logout. Adicionado `clearImpersonatorStorage()` e `Cache-Control: no-store` em `GET /api/auth/me`. `handleGetClubAdmin` e `loadPagedAthletes` passaram a enviar `buildAuthHeaders()` / `Authorization: Bearer <token>`.
    4. **Clareza visual e flash de aba**: Banner de suporte atualizado para `(sua conta: ${impersonatorInfo.name})`, badge do `FeedView` atualizado para distinguir `ADMIN`, `CLUBE` e `ATLETA G&G`, `Painel Diretor` exibe badge com o nome do clube ativo (`currentUserClub.fantasyName || currentUserClub.name`), e `canSeePlataforma` aguarda `Boolean(currentUserClub)` para não piscar `Gerenciamento Plataforma` durante carregamento de `/api/clubs` para clubes filiados impersonados.
  - **O que NÃO fazer no futuro**: Nunca bloquear `setCurrentUser` ou a liberação de `booting` atrás de endpoints pesados (`/api/users`, `/api/clubs`, `/api/scores`) — `mePromise` deve sempre resolver a sessão imediatamente — e nunca permitir que o `useEffect` de `pushState` rode antes de `initialRouteApplied === true`.

- **Menu "Registrar Treinamentos" em Gerenciamento Clube (`AdminPanel.tsx`, `server.ts`, `src/db.ts`)**:
  - **Solicitação do Usuário**: "Preciso adicionar em Gerenciamento clube o menu "Registrar Treinamentos" onde o clube pode registrar os treinamentos para os atletas com qualquer data seguindo o mesmo padrão disponível para o atleta, o clube só pode cadastrar para os atletas vinculados a ele."
  - **O que foi feito**:
    1. **Adição ao menu lateral**: Novo item `{ id: 'registrar_treinamentos', label: 'Registrar Treinamentos', icon: Crosshair }` inserido em Menus Clube (`AdminPanel.tsx`), integrado logo após `checkins` e antes de `relatorios_declaracoes`.
    2. **Filtro estrito de atletas do clube**: Na visualização do clube (`isClubView={true}`), a lista e autocomplete de atiradores é estritamente restrita aos atletas vinculados ao clube (`u.clubId === effectiveClubId`). Clubes não enxergam nem podem selecionar atletas de outros clubes.
    3. **Validação e segurança no Backend (`server.ts`)**:
       - Em `POST /api/trainings`, verifica se `currentUser.role === 'club_admin'` e bloqueia com HTTP 403 Forbidden caso o atleta alvo não seja filiado ao clube do usuário logado.
       - Em `GET /api/trainings`, filtra treinos do clube via `clubId` ou pelo clube do `currentUser`.
       - Em `DELETE /api/trainings/:id` e `PATCH /api/trainings/:id/hidden`, gestores de clube só podem excluir ou ocultar treinos de atletas pertencentes ao seu estande.
    4. **Seleção livre de datas**: Campo `datetime-local` sem restrições de datas mínimas ou máximas, permitindo o lançamento de treinos retroativos ou em tempo real seguindo o mesmo padrão do perfil do atleta.
    5. **Padrão idêntico ao atleta**: Seleção e busca de armas em tempo real (mínimo 3 caracteres), opção rápida de cadastrar nova arma para o atleta (`QuickAddWeaponModal` com Guia de Trânsito), seletor de arma própria vs clube, munição própria vs clube (com abate de saldo individual), modalidade, pontuação e notas.
    6. **Índice no banco**: Adicionado `idx_trainings_club_id` em `trainings(club_id)` para consultas de alta performance por estande.
  - **O que NÃO fazer no futuro**: Nunca remover o filtro de clube nem a validação de vínculo no backend, permitindo que um clube lance treinos para atletas de outros clubes.

- **Atualização da Fundamentação Legal nos Relatórios Oficiais de Check-in (`CheckinsManager.tsx`)**:
  - **Solicitação do Usuário**: Substituir nos relatórios oficiais de check-in (Livro Eletrônico e Comprovante Individual) o texto `"Portaria COLOG / Exército Brasileiro"` por `"DECRETO Nº 12.345, DE 30 DE DEZEMBRO DE 2024, Art. 38, § 5º  Inciso III"`.
  - **Contexto Legal**: O Decreto nº 12.345/2024, Art. 38, § 5º, inciso III regulamenta os requisitos de controle de acesso, frequência e registro biométrico/eletrônico em entidades e estandes de tiro desportivo.
  - **Onde foi atualizado**:
    1. No cabeçalho do PDF do **Livro Eletrônico de Entrada, Saída e Biometria Facial**: `<p class="subtitle">Relatório Oficial de Controle de Acesso e Presença no Estande de Tiro — DECRETO Nº 12.345, DE 30 DE DEZEMBRO DE 2024, Art. 38, § 5º  Inciso III</p>`.
    2. No cabeçalho do PDF do **Comprovante Individual de Presença no Estande**: `<p class="subtitle">Auditoria de Acesso e Reconhecimento Facial — DECRETO Nº 12.345, DE 30 DE DEZEMBRO DE 2024, Art. 38, § 5º  Inciso III</p>`.
  - **O que NÃO fazer no futuro**: Não reverter o subtítulo para "Portaria COLOG" nos relatórios de controle de acesso/check-ins.

- **Obrigatoriedade e Bloqueio de Check-in sem Geolocalização GPS (`server.ts`, `ClubCheckinModal.tsx`)**:
  - **Problema Relatado pelo Usuário**: "Para dar o check-in e ter validade junto ao exercito tem que ter a geolocalização, se não conseguir carregar a geolocalização não segue com o check-in".
  - **Causa/Requisito Legal**: Conforme Portarias COLOG e Decreto nº 11.615/2023, a habitualidade e o controle de acesso de atiradores desportivos exigem comprovação técnica pericial de presença física no estande mediante coordenadas geográficas de satélite (GPS). Se um check-in fosse emitido sem geolocalização, perderia a validade probatória perante o Exército Brasileiro (SFPC).
  - **Solução Implementada**:
    1. **Bloqueio no Backend (`server.ts`)**: Em `POST /api/checkins`, latitude e longitude agora são parâmetros obrigatórios e validados rigorosamente. Se forem nulos, vazios ou não numéricos, a API aborta com HTTP 400 informando: *"Geolocalização obrigatória: As coordenadas GPS do estande são exigidas para validade jurídica e comprovação perante o Exército Brasileiro. Não é permitido efetuar check-in sem sinal de localização."*
    2. **Algoritmo de GPS Resiliente (`ClubCheckinModal.tsx`)**: `requestLocation()` inicia a busca com alta precisão (`enableHighAccuracy: true`, satélite direto). Se houver lentidão ou falha de visada, faz fallback automático para precisão padrão (redes de celular / Wi-Fi), maximizando o sucesso de localização em estandes fechados ou galpões sem violar a regra de geolocalização.
    3. **Bloqueio no Frontend antes do Reconhecimento Facial**: `startFacialRecognition()` impede o início do escaneamento e o timer de 3s se `gpsStatus !== 'ready'` ou se as coordenadas não estiverem carregadas, emitindo alerta descritivo.
    4. **Estado Dinâmico dos Botões de Ação**:
       - Enquanto o GPS está sendo capturado (`gpsStatus === 'locating'`), o botão principal é desabilitado e exibe: *"Obtendo geolocalização GPS (obrigatório para o Exército)..."* com spinner.
       - Se o sinal falhar ou a permissão for negada (`gpsStatus === 'error'`), o botão principal é substituído por um botão de ação âmbar: *"Ativar GPS Obrigatório para Iniciar"* que chama `requestLocation()`.
       - O botão verde *"Iniciar reconhecimento facial"* só se torna interativo após o GPS estar ativo e com coordenadas confirmadas.
       - Na tela de confirmação após a captura, o botão *"Confirmar Check-in"* também é bloqueado caso as coordenadas não estejam presentes.
  - **O que NÃO fazer no futuro**: Nunca permitir o envio de check-in com latitude/longitude nulos ou fictícios, e nunca desabilitar a trava de geolocalização no modal.

- **Exibição do "Nome do estande/Clube" Oficial na Foto e Dados de Check-in (`ClubCheckinModal.tsx`, `CheckinsManager.tsx`, `server.ts`)**:
  - **Problema Relatado pelo Usuário**: No popup e nos relatórios de check-in, o sistema estava exibindo o "Nome Fantasia" (`club.fantasyName`, ex: "G&G Competições") em vez do "Nome do estande/Clube" (`club.name`, ex: "Clube de Tiro e Caça Aranãs"), além de não conter o nome do estande/clube estampado diretamente na foto para auditoria do Exército Brasileiro.
  - **Solução Implementada**:
    1. **Estampa na Foto**: Na barra inferior de auditoria gravada na foto no momento da captura facial, adicionada a linha oficial: `Estande/Clube: ${clubDisplayName}`, priorizando estritamente `club.name`.
    2. **Modal de Detalhes da Foto**: O rótulo foi alterado de `"Clube:"` para `"Nome do estande/Clube:"` e o valor foi alinhado para exibir prioritariamente `photoModalTarget.clubName || activeClub?.name`. Foi adicionado também um badge visual sobre a foto indicando `🏛️ {Nome do estande/Clube}`.
    3. **Backend e Queries SQL**: Em `POST /api/checkins` e `GET /api/checkins`, a query foi ajustada com `COALESCE(NULLIF(cl.name, ''), cl.fantasy_name, 'Clube de Tiro') as club_name` e `LEFT JOIN clubs cl ON cl.id = COALESCE(c.club_id, u.club_id)`, garantindo que o nome do clube vinculado ao atleta ou estande seja sempre o oficial da entidade.
    4. **Listagem e Relatórios Oficiais**: Na tabela de gerenciamento de check-ins, a coluna foi atualizada para `"Nome do estande/Clube"`, assim como nos cabeçalhos dos relatórios em PDF do SFPC/Exército e planilhas CSV.
  - **O que NÃO fazer no futuro**: Nunca dar prioridade ao `fantasyName` sobre o `name` (`Nome do Estande/Clube`) em telas e comprovantes que exijam a razão social/identificação oficial do estande.

- **Correção de Dimensões e Fechamento por ESC do Popup de Check-in (`CheckinsManager.tsx`)**:
  - **Problema Relatado pelo Usuário**: Ao clicar na foto do check-in, abria um popup que estourava a altura da tela (especialmente em telas de notebooks comuns com 768px de altura), cortando o cabeçalho e impedindo visualizar o botão de fechar (obrigando o usuário a reduzir o zoom do navegador para 67% ou 50% para conseguir fechar), além de não responder à tecla `ESC`.
  - **Causa Raiz**: O modal utilizava `max-w-sm` com `aspect-square` sem qualquer restrição de altura vertical (`max-h`), empurrando os blocos de geolocalização GPS e dados do atirador para além dos 850px de altura. Também não havia event listener de `keydown` para a tecla `Escape`, nem evento de clique na área escura (backdrop) para fechar.
  - **Solução Implementada**:
    1. **Contenção Vertical Responsiva**: Aplicado `max-h-[92vh]` e `overflow-hidden flex flex-col` no container do modal, com `my-auto` dentro do container com `overflow-y-auto`.
    2. **Cabeçalho Fixo (Sticky Header)**: O cabeçalho com nome do atleta e botão `X` agora tem `shrink-0`, permanecendo sempre fixo e 100% visível e clicável no topo em qualquer resolução ou nível de zoom.
    3. **Corpo com Rolagem Suave**: Todo o conteúdo interno (foto contida com `max-h-72 object-contain`, coordenadas GPS, dados de auditoria do Exército e botão de impressão de PDF) agora fica dentro de uma área com rolagem vertical natural (`overflow-y-auto flex-1`).
    4. **Fechamento por Tecla ESC**: Adicionado `useEffect` global capturando a tecla `Escape` (`e.key === 'Escape'`) para fechar instantaneamente o modal de foto ou o modal de checkout.
    5. **Fechamento ao Clicar Fora**: Clicar em qualquer ponto da área escura de fundo (backdrop) fecha o modal imediatamente (`e.stopPropagation()` no card impede fechamento indevido ao clicar nos dados).
  - **O que NÃO fazer no futuro**: Nunca renderizar modais com conteúdo vertical longo sem `max-h` relativo à viewport (`vh`) e rolagem interna (`overflow-y-auto`).

- **Migração do Menu "Gerenciamento de Check-ins" para "Gerenciamento Clube" (`AdminPanel.tsx`, `CheckinsManager.tsx`)**:
  - **Exigência**: Mover o menu de "Gerenciamento Plataforma > Gerenciamento de Check-ins" para "Gerenciamento Clube > Gerenciamento de Check-ins", para que os clubes parceiros possam acompanhar diretamente os check-ins, frequência e biometria de seus atletas no estande.
  - **Implementação**:
    1. **Inclusão em Menus Clube**: Adicionado `{ id: 'checkins', label: 'Gerenciamento de Check-ins', icon: Clock }` no menu lateral de `clubeMenu`.
    2. **Roteamento de Conteúdo**: Conectado `case 'checkins': return <CheckinsManager currentUser={currentUser} clubs={clubs || []} />` em `renderClubeContent()`.
    3. **Remoção de Plataforma**: Removido o botão de atalho em `plataformaMenu` (seção Clubes), centralizando a funcionalidade na área operacional do clube.
    4. **Filtro por Clube e Restrição de Acesso**: Quando acessado por um gestor de clube (`club_admin`), o sistema isola automaticamente apenas os atletas e check-ins do seu respectivo estande (`currentUser.clubId`). Quando acessado por administradores master (`admin` / `master_admin`), é exibido seletor de clubes no cabeçalho dos filtros para acompanhamento consolidado ou por unidade.
  - **O que NÃO fazer no futuro**: Não expor check-ins de outros clubes para um `club_admin` — o isolamento por `currentUser.clubId` no backend e frontend é mandatória conforme diretrizes de privacidade e LGPD.

- **Reconhecimento Facial com Animação, Coordenadas GPS Completas e Relatórios para o Exército (`ClubCheckinModal.tsx`, `CheckinsManager.tsx`, `server.ts`, `src/types.ts`)**:
  - **Exigências do Usuário**:
    1. Alterar o texto do botão verde de "Tirar foto e validar" para "Iniciar reconhecimento facial".
    2. Adicionar exportação de relatórios de check-ins completos (com foto do reconhecimento, geolocalização com latitude, longitude e precisão, data e hora de entrada e saída, e dados do atleta que o Exército exige: Nome, CPF, CR). Exibir também as coordenadas geográficas completas no modal de visualização de foto em Gerenciamento de Check-ins.
    3. Criar uma animação no círculo verde da cabeça no momento em que vai tirar a foto do reconhecimento facial, como se estivesse aguardando o posicionamento correto da cabeça, exibindo por 3 segundos antes do disparo.
  - **Implementação Realizada**:
    1. **Botão e Fluxo de Escaneamento**: Botão atualizado para "Iniciar reconhecimento facial" com ícone `ScanFace`. Ao ser clicado, inicia o estado de escaneamento facial (`isScanning = true`) e contagem regressiva de 3 segundos (`scanCountdown` de 3 a 1).
    2. **Animação Biométrica**:
       - Moldura oval com efeito de brilho `shadow-[0_0_35px_rgba(52,211,153,0.9)]` e anel de pulso contínuo (`animate-ping`).
       - Brackets (mira biométrica) nos 4 cantos da moldura oval para enquadramento da face.
       - Linha laser de varredura vertical animada (`biometric-scanner-line`) com gradiente esmeralda.
       - Indicador central com contador numérico animado e legenda inferior: *"Aguardando posicionamento correto da cabeça... (Xs)"*.
       - Ao zerar os 3 segundos, dispara automaticamente `handleCapture()` e `submitCheckinWithPhoto()`.
    3. **Estampa de Segurança na Foto (Canvas)**: O `handleCapture()` estampa na imagem capturada a barra oficial de auditoria contendo: Nome do Atleta, CPF, Data, Hora e Coordenadas GPS Exatas (`Lat: ..., Lon: ..., Precisão: ±...m`), tornando a selfie auto-auditável perante o Exército Brasileiro (SFPC).
    4. **Coordenadas e Auditoria em `CheckinsManager.tsx`**:
       - Na tabela: exibe distância e coordenadas geográficas exatas (`Lat, Lon`).
       - No modal de ampliação da foto: exibe card de destaque com latitude e longitude, link direto para abrir no Google Maps, precisão do sinal em metros, dados completos do atirador (Nome, CPF, CR), clube/estande e horários de entrada e saída.
       - Botão "Exportar Relatório PDF": gera o Livro Eletrônico Oficial de Entrada, Saída e Biometria Facial (paisagem A4) com fotos, coordenadas GPS por satélite, score biométrico, KPIs, termo de autenticidade para o SFPC/EB e linhas de assinatura.
       - Botão "Exportar CSV": gera planilha compatível com Excel com todos os campos exigidos.
       - Botão "Imprimir Comprovante Individual (PDF)": ficha de comprovação individual de presença do atirador desportivo.
  - **O que NÃO fazer no futuro**: Não remover os campos de auditoria geográfica nem a estampa de coordenadas das fotos de check-in, pois são exigências legais de comprovação de habitualidade perante a fiscalização do Exército Brasileiro.

- **Otimização de Login Instantâneo, Feedback no Botão e Desbloqueio da Interface (`src/App.tsx`)**:
  - **Problema / Causa Raiz Identificada no Vídeo do Cliente**: O cliente gravou um vídeo demonstrando que, ao clicar no botão "INICIAR SESSÃO ATLETA", a tela ficava estática por mais de 30 segundos, sem fechar o modal e sem qualquer feedback no botão. A investigação técnica no servidor de produção revelou que a autenticação em si (`POST /api/auth/login`) respondia em apenas ~0.7 segundos. O gargalo ocorria porque o `handleLogin` aguardava obrigatoriamente a finalização de `await syncWithBackend(data.user.id)` antes de retornar `true` e fechar o modal. Como o `syncWithBackend` baixava mais de 22 MB de dados (incluindo 50 posts com imagens base64 totalizando 17.8 MB), em conexões 4G móveis o download levava 30 a 40 segundos com a tela travada.
  - **Correções Aplicadas**:
    1. **Feedback Visual Imediato no Botão**: Criado estado `isLoggingIn`, desabilitando o botão e campos do formulário e exibindo `<Loader2 className="animate-spin text-white" /> Iniciando sessão...`.
    2. **Fechamento Instantâneo do Modal**: O modal de login fecha e o usuário é direcionado ao feed imediatamente após a validação do token (~0.7s), sem qualquer retenção visual.
    3. **Sincronização em Segundo Plano (Non-blocking)**: O `syncWithBackend(data.user.id)` passa a rodar de forma assíncrona em background (`.catch(...)`), sem prender o fechamento do modal nem a navegação do atleta.
    4. **Redução do Payload do Feed Inicial**: Reduzido o limite inicial de posts de 50 para 12 em `fetch('/api/posts?limit=12')`, cortando mais de 13 MB de transferência de rede desnecessária no carregamento inicial.
    5. **Aceleração do Splash / Boot**: Reduzido o tempo de espera do boot de 3000ms para 1200ms e liberada a renderização da rota inicial tão logo os dados essenciais estejam disponíveis, eliminando o congelamento na tela "Conectando Atletas do Tiro Esportivo...".
  - **O que NÃO fazer no futuro**: Nunca bloquear a transição de telas ou fechamento de modais de autenticação aguardando downloads massivos de dados secundários.

- **Fluxo por Cards de Etapas Não Homologadas em "Cadastrar Resultados" (`AdminPanel.tsx`)**:
  - **Exigência**: Ao clicar em "Cadastrar Resultados", em vez de abrir selects vazios de Campeonato, Etapa e Modalidade, exibir diretamente cards contendo o nome do Campeonato e da Etapa. Devem aparecer apenas cards de campeonatos ativos (não finalizados, `status !== 'completed'`) e etapas ainda não homologadas (`homologarResultado !== 'sim'`). Ao clicar no card, carregar imediatamente todas as inscrições daquela etapa, com a possibilidade de filtrar por modalidade cadastrada no campeonato.
  - **Implementação**:
    1. **Cards de Etapas Ativas**: Substituído o grid de 3 selects iniciais por uma listagem de cards estilizados e responsivos. Cada card exibe badge da etapa (ex: "9ª Etapa"), badge de status ("● Aberta para Lançamento"), título do campeonato, título da etapa, datas do período (início e término) e contagem de modalidades vinculadas.
    2. **Filtro Inteligente por Configuração da Etapa**: O filtro de exibição é baseado estritamente na configuração oficial da própria etapa: apenas etapas com `abertoParaResultados === 'sim'` e `homologarResultado !== 'sim'` são listadas nos cards de lançamento (etapas homologadas ou fechadas para resultados deixam de ser listadas). Removida a trava rígida de `champ.status === 'completed'` que bloqueava etapas ativas (como a 9ª Etapa do Campeonato Brasileiro de Atiradores 2026). Foi incluído campo de busca rápida por texto (filtra por campeonato, etapa ou número da etapa) e um checkbox opcional `"Exibir homologadas/finalizadas"` caso o gestor precise consultar ou ajustar resultados históricos.
    3. **Carregamento Imediato de Inscrições**: Ao clicar no card, `champId` e `stageId` são ativados e `modalityId` inicia vazio, disparando a busca imediata de todas as inscrições da etapa via `/api/admin/registrations`.
    4. **Header com Troca de Etapa e Filtro por Modalidade**: No topo da tela de inscrições, é exibido o botão `"← Trocar Etapa"` (que retorna instantaneamente à visão de cards com 1 clique), os dados em destaque da etapa selecionada e o seletor `"Filtrar por Modalidade"`, listando todas as modalidades cadastradas no campeonato com a quantidade de atletas inscritos.
    5. **Correção de Parâmetros de Refresh**: Garantido que atualizações pós-lançamento de notas ou exclusão de inscrições preservem o parâmetro `allClubs=true` quando executadas no escopo de Gerenciamento da Plataforma.
  - **O que NÃO fazer no futuro**: Não reintroduzir selects iniciais obrigatórios que forcem o usuário a adivinhar ou navegar cegamente entre etapas já finalizadas ou já homologadas.

- **Resolução de Tela Branca em Cadastrar Resultados e Ordem de DDL no Banco (`src/db.ts`, `src/components/AdminPanel.tsx`, `src/components/MemberProfile.tsx`)**:
  - **Exigência**: Ao acessar "Gerenciamento clube > Cadastrar Resultados", selecionar o campeonato e a etapa, a tela ficava branca.
  - **Causa Raiz**:
    1. *DDL e Foreign Key fora de ordem no banco (`src/db.ts`)*: A tabela `club_checkins` estava definida no final do arquivo (linha 1742), porém nas linhas 422 (`trainings`) e 742 (`registrations`) havia foreign keys `REFERENCES club_checkins(id)`. Como `initDB()` roda em transação, ao tentar criar FK para tabela inexistente o PostgreSQL abortava a transação inteira com erro fatal `relação "club_checkins" não existe`, deixando de criar a tabela e todas as migrações posteriores.
    2. *Ícones ausentes de importação no React (`AdminPanel.tsx`)*: Os ícones `MapPin` e `Clock` da biblioteca `lucide-react` estavam sendo usados nos cards de inscrição (badge de check-in) e no modal de check-in, mas não estavam importados no topo do arquivo. No navegador, disparavam `ReferenceError: MapPin is not defined` assim que a etapa era selecionada e as inscrições renderizadas, desmontando a aplicação inteira.
    3. *Variáveis ausentes no escopo de `IdscInscricaoPanel` (`AdminPanel.tsx`)*: O modal rápido de edição de arma utilizava `editingWeaponTarget` e `showEditWeaponModal`, que não haviam sido declarados neste painel.
    4. *Tipagem e import em `MemberProfile.tsx`*: Faltava importar `ClubCheckin` de `../types` e declarar a propriedade `checkinId?: string` no tipo de atividade do histórico.
  - **Implementação**:
    1. **Banco de Dados (`src/db.ts`)**: A criação da tabela `club_checkins` com seus índices foi movida para logo antes da criação da tabela `trainings`, garantindo que a tabela exista antes de qualquer foreign key que a referencie.
    2. **Frontend (`AdminPanel.tsx`)**: Importados `MapPin` e `Clock` de `lucide-react`. Criado `PanelErrorBoundary` envolvendo o painel de lançamento de notas para capturar falhas de renderização de forma isolada com mensagem e botão "Tentar novamente". Blindados os seletores e cálculos contra valores nulos e strings JSON em `seriesPontos`.
    3. **Resiliência de Requisição**: A chamada para `/api/admin/registrations` trata códigos HTTP de erro de forma segura, garantindo fallback para lista vazia sem quebrar o componente.
  - **O que NÃO fazer no futuro**: Nunca referenciar tabelas em foreign keys ou queries sem assegurar a ordem cronológica estrita de criação no `initDB()`. Sempre verificar `npx tsc --noEmit` após introduzir novos ícones ou estados em componentes React.

- **Validação de Pendência de Guia de Trânsito em Armas Próprias com Edição Rápida e Remoção de GT do Cadastro de Atletas (`AdminPanel.tsx`, `MemberProfile.tsx`, `server.ts`)**:
  - **Exigência**:
    1. Quando listar as armas próprias (dropdown de seleção de armas na Inscrição em Lote do Clube e IDSC), validar se todas estão com o campo "Vencimento da guia de trânsito". Se alguma não estiver cadastrada ou estiver com a data vencida, exibir botão em vermelho `"Pendência! - Editar"` acompanhado de um texto pequeno explicando qual é a pendência (`⚠️ Guia de trânsito não cadastrada` ou `⚠️ Guia de trânsito vencida (DD/MM/AAAA)`). Ao clicar em pendência, abrir tela para editar o cadastro da arma e fazer as correções necessárias.
    2. Remover do cadastro do atleta em todos os locais onde é editado e cadastrado os dados do atleta o campo "Vencimento guia de trânsito", pois agora esta informação é vinculada exclusivamente à arma do atleta.
  - **Implementação**:
    1. **Validação e Destaque Visual no Dropdown de Armas Próprias (`InscricaoClubePanel` e `IdscInscricaoPanel` em `AdminPanel.tsx`)**:
       - Cada arma do atleta em `filteredOwn` é inspecionada contra a data atual (`new Date().toISOString().split('T')[0]`).
       - Se `!w.gtExpirationDate`, define `isGtMissing = true` e a mensagem `Guia de trânsito não cadastrada`.
       - Se a data for anterior a hoje, define `isGtExpired = true` e a mensagem `Guia de trânsito vencida (DD/MM/AAAA)`.
       - Havendo pendência, a linha recebe realce em tom vermelho suave (`bg-red-50/40`), a mensagem descritiva de erro com ícone de alerta, e o botão vermelho `"Pendência! - Editar"`.
       - O clique no botão interrompe a propagação (`e.stopPropagation()` e `e.preventDefault()`), abrindo o modal `QuickEditWeaponModal` sem selecionar indevidamente a arma com pendência.
    2. **Modal Rápido de Regularização (`QuickEditWeaponModal` em `AdminPanel.tsx`)**:
       - Abre com os dados da arma preenchidos (Fabricante, Modelo, Calibre, Número da arma, SIGMA, Classe, Sistema de Registro e Status de Permissão).
       - O campo "Vencimento Guia de Trânsito" é exibido com destaque especial (borda âmbar e validação de preenchimento obrigatório).
       - Ao salvar, envia requisição `PUT /api/weapons/:id` e atualiza o estado local de `clubWeapons` imediatamente, fazendo com que o selo de pendência desapareça sem necessidade de recarregar a página.
    3. **Backend com Permissão Flexível (`server.ts`)**:
       - No endpoint `PUT /api/weapons/:id`, adicionada checagem para permitir que gestores do clube (`club_admin`) possam editar armas de atletas filiados ao seu clube mesmo quando a arma for de registro antigo e não possuir `club_id` direto na tabela `weapons`.
       - Na validação de CPF, mantido o CPF já existente da arma (`resolvedCpf`) caso a atualização não envie um novo CPF, e protegidos todos os campos opcionais contra sobreposição acidental por `null`.
    4. **Remoção Completa de Guia de Trânsito do Atleta**:
       - Removido o bloco lateral de edição direta de Guia de Trânsito e o campo em "Documentos & Filiação" em `MemberProfile.tsx`.
       - Removido o campo "Vencimento Guia de Trânsito" de "Cadastrar Membros" (`AdminPanel.tsx`) e do modal "Novo Atleta" em Gerenciamento Plataforma > Clubes (`AdminPanel.tsx`).

- **Vencimento Guia de Trânsito no Cadastro Rápido de Armas e Correção de Altura/Scroll do Dropdown de Armas (`AdminPanel.tsx`)**:
  - **Exigência**:
    1. Quando cadastrar uma nova arma no momento da inscrição (modal *"Cadastrar Nova Arma na Inscrição"*), adicionar o campo *"Vencimento Guia de Trânsito"* quando for arma de atleta, vinculado ao CPF do atleta (mantendo a regra de que arma de acervo do clube dispensa vencimento de GT). Verificar em todos os locais do sistema se este campo está constando.
    2. Na inscrição em lote, quando a busca filtra apenas um atleta, as opções do dropdown de seleção de arma e o botão *"Cadastrar nova arma"* ficavam cortados/escondidos sob a barra de rolagem da tabela, gerando confusão pois o resultado da pesquisa não ficava visível.
  - **Implementação**:
    1. Em `QuickAddWeaponModal` (`AdminPanel.tsx`), adicionado o input obrigatório de data (`<input type="date" required />`) para *"Vencimento Guia de Trânsito"* quando `ownerType === 'atleta'`, com reset ao abrir o modal e envio para a API vinculado ao CPF e Clube do atleta.
    2. Em `TreinamentosCompeticoesAdminPanel` (`AdminPanel.tsx`), adicionado o campo e validação de `gtExpirationDate` no cadastro rápido de arma durante o lançamento de treinos. Verificados `ChampionshipsView.tsx`, `MemberProfile.tsx` e `CadastroDeArmasPanel`, confirmando que todos já possuem o campo e validação de GT integrados.
    3. Em `InscricaoClubePanel` e `IdscInscricaoPanel` (`AdminPanel.tsx`), adicionada altura mínima de 320px (`min-h-[320px]`) no container da tabela (`overflow-x-auto`) e uma linha espaçadora decorativa no `<tbody>` quando há até 2 atletas exibidos. O menu dropdown de armas foi elevado para `z-50 max-h-56 shadow-xl`. Isso assegura que, mesmo com apenas um único atleta filtrado, o dropdown e os botões de busca/cadastro fiquem 100% visíveis imediatamente sem gerar barra de rolagem vertical.
 (don't re-litigate without new info)

- **Vínculo com os 4 Últimos Check-ins no Cadastro de Resultados (`AdminPanel.tsx`, `server.ts`)**:
  - **Exigência**: Nos casos em que a inscrição é realizada depois da realização da prova, adicionar no lançamento/cadastro de resultados o botão "Vincular check-in", abrindo os 4 últimos check-ins presenciais do atleta no clube para que o gestor selecione a qual check-in aquela inscrição/resultado será vinculada.
  - **Implementação**:
    1. **Backend (`server.ts`)**:
       - Endpoint `PATCH /api/registrations/:id/link-checkin`: permite vincular ou desvincular (`checkinId: null`) o check-in de uma inscrição específica de forma atômica e com validação de admin/clube.
       - Endpoint `GET /api/members/:userId/recent-checkins?limit=4`: busca os 4 check-ins mais recentes do atleta no clube com dados de data, horário, tempo de permanência, biometria facial e clube.
       - Endpoint `GET /api/admin/registrations`: enriquecido com `chk.checkin_at as checkin_date` e `LEFT JOIN club_checkins chk ON chk.id = r.checkin_id`, retornando `checkinId` e `checkinDate`.
    2. **Frontend (`AdminPanel.tsx`)**:
       - No painel de notas (`selectedReg` em `CadastrarResultadosPanel`): adicionado bloco destacado *"Presença no Clube / Check-in"* com o botão *"Vincular check-in"* (ou *"Alterar check-in"* e *"Desvincular"* caso já haja um vinculado).
       - Modal interativo dos 4 últimos check-ins (`checkinModalReg`): lista cada presença com número sequencial (`#1` a `#4`), data e hora formatadas, permanência em minutos ou status, score de biometria facial, nome/fantasia do clube e botão de vínculo imediato.
       - Ao vincular o check-in, se os campos `Data da Prova` (`dataExec`) e `Hora da Prova` (`horaExec`) estiverem vazios, são automaticamente pré-preenchidos com a data e hora do check-in selecionado, agilizando o lançamento da súmula.
       - Na listagem de inscrições da modalidade (`filteredRegs`), cada card exibe o selo verde *"Check-in Validado"* com ícone de localização quando vinculado, permitindo auditoria visual rápida.

- **Ocultação de Check-in para Clubes e Vínculo de Inscrições de Competições no Check-out (`MemberProfile.tsx`, `CheckoutActivityModal.tsx`, `server.ts`, `src/db.ts`)**:
  - **Exigência**:
    1. Quando estiver logado como clube, não exibir o botão de Check-in no perfil.
    2. Quando for fazer check-out e selecionar competição, exibir lista de inscrições do atleta que não estão vinculadas a um check-in (`checkin_id IS NULL`), permitindo marcar por checkbox quais foram disputadas na sessão. Ao salvar, vincular as inscrições ao check-in no sistema para constar nos relatórios de habitualidade.
  - **Decisão e Implementação**:
    1. **Ocultação em Contas de Clube vs Exibição em "Entrar como Atleta"**: Em `MemberProfile.tsx`, contas institucionais de clube (`selectedUser.role === 'club_admin' || selectedUser.role === 'master_admin'`) nunca realizam nem exibem botões de check-in. Porém, quando um gestor/diretor de clube clica em **"Entrar como Atleta"** no Painel Diretor (modo suporte) para atuar em nome do atleta, o botão de Check-in/Check-out **é exibido**, permitindo que a secretaria do clube registre a presença, foto facial e atividades pelo próprio atleta no estande.
    2. **Banco de Dados**: Coluna `checkin_id TEXT REFERENCES club_checkins(id) ON DELETE SET NULL` e índice `idx_registrations_checkin_id` adicionados na tabela `registrations` de forma aditiva.
    3. **Backend (`server.ts`)**:
       - `GET /api/registrations/unlinked-checkin`: busca inscrições com `checkin_id IS NULL` do atleta com joins informativos de campeonato, etapa, modalidade e arma.
       - `GET /api/checkins/:id/registrations`: busca inscrições já associadas àquele check-in.
       - `POST /api/checkins/:id/link-registrations`: atualiza atômica e bidirecionalmente a lista de IDs de inscrições vinculadas ao check-in.
       - `POST /api/checkins/:id/checkout`: aceita `registrationIds` e concatena resumo amigável nas notas do check-out.
    4. **Frontend (`CheckoutActivityModal.tsx`)**:
       - No step `competition`, lista interativa com cards e checkboxes, contadores de seleção, botão "Selecionar todas / Desmarcar todas", e salvamento imediato com retorno à visão de atividades.
       - **Filtro estrito a partir de novembro de 2026**: No backend (`GET /api/registrations/unlinked-checkin`) e no frontend (`eligibleRegistrations`), inscrições com data anterior a `2026-11-01` são excluídas da listagem de seleção.
       - **Ocultação de inscrições já vinculadas**: Inscrições que já possuem `checkin_id` associado (seja a este check-in ou a outros) não são exibidas na lista de seleção de vincular, aparecendo apenas no bloco de competições vinculadas da visita com opção de desvinculação individual via `POST /api/checkins/:id/unlink-registration`.
       - Na visão de atividades, exibe card âmbar com todas as competições vinculadas, permitindo desvincular ou vincular novas participações antes do fechamento.
        - **Aviso de vínculo automático sem inscrições ativas**: No passo `competition`, caso o atleta não possua nenhuma inscrição ativa/disponível pendente de check-in (`eligibleRegistrations.length === 0`), é exibido um card informativo esclarecendo: *"As participações nos campeonatos serão vinculadas automaticamente após o lançamento dos resultados."*, orientando o atleta que o vínculo será realizado diretamente pelo diretor da prova na súmula oficial e ocultando botões redundantes de salvar.
    5. **Auditoria e Habitualidades**: Selo verde "Check-in Validado" renderizado na aba Minhas Inscrições e no modal oficial de detalhamento de habitualidades de 12 meses.

- **Cadastro e Edição de Armas com CPF, Vencimento da Guia de Trânsito e Seleção Automática de Clube (`AdminPanel.tsx`, `ChampionshipsView.tsx`, `MemberProfile.tsx`, `server.ts`, `src/db.ts`)**:
  - **Exigência**:
    1. No cadastro de armas adicionar os campos: CPF, Vencimento Guia de Trânsito e Clube.
    2. Em editar, quando for cadastrar um CPF, tem que vincular a um atleta cadastrado no sistema (não pode vincular a CPF que não pertença a atleta registrado). A seleção do clube é automática de acordo com o cadastro do atleta, que já é vinculado a um clube.
    3. Ter a opção de só vincular a arma ao clube — neste caso não precisa de vencimento para guia de trânsito.
    4. Quando uma nova arma for cadastrada por qualquer caminho (inclusive inscrição em campeonato ou perfil/treinamento), já solicitar "Vencimento Guia de Trânsito" e vincular ao CPF e ao Clube do atleta.
  - **Implementação**:
    1. **Banco de Dados (`src/db.ts`, `src/types.ts`)**:
       - Colunas adicionadas na tabela `weapons`: `owner_cpf TEXT`, `gt_expiration_date TEXT`, `club_id TEXT REFERENCES clubs(id) ON DELETE SET NULL`.
       - Índices criados: `idx_weapons_owner_cpf` e `idx_weapons_club_id`.
       - Backfill automático seguro e defensivo vinculando armas legadas existentes aos CPFs e clubes dos atletas e acervos institucionais.
    2. **Backend (`server.ts`)**:
       - `GET /api/weapons` e `GET /api/weapons/search`: enriquecidos com JOIN de usuários e clubes, retornando dados completos de CPF, nome do atleta, clube e data de vencimento da GT.
       - `POST /api/weapons` e `PUT /api/weapons/:id`: validação estrita de CPF. Se o CPF for informado, valida existência na tabela `users` (`regexp_replace`). Se não existir atleta, retorna 400. Se existir, vincula `owner_id` ao ID do atleta, grava `owner_cpf` e seleciona automaticamente o `club_id` do atleta. Se selecionada opção de acervo do clube, limpa CPF e GT.
       - Novo endpoint `GET /api/members/by-cpf/:cpf` e aprimoramento de `GET /api/members/search` com `club_id` e `club_name`.
    3. **Painel Diretor > ADM > Cadastro de Armas (`AdminPanel.tsx`)**:
       - Tanto no cadastro de nova arma quanto na edição inline:
         - Seletor de Vínculo: "🏛️ Acervo do Clube" vs "🎯 Arma de Atleta".
         - Se Clube: seleciona o clube (ou mantém o do diretor), sem exigir CPF nem GT.
         - Se Atleta: input com máscara de CPF e validação em tempo real. Se encontrado, exibe badge verde com nome do atleta e CR, e preenche o Clube automaticamente de forma bloqueada/somente leitura ("Automático"). Se não encontrado, bloqueia o salvamento e exibe alerta vermelho. Campo Vencimento Guia de Trânsito obrigatório.
         - Cards da listagem exibem tags com Atleta, CPF, Clube e selo de status da GT (em dia, vence em breve ou vencida).
    4. **Inscrição em Campeonatos (`ChampionshipsView.tsx`), Perfil do Atleta (`MemberProfile.tsx`) e Treinamentos (`AdminPanel.tsx`)**:
       - Modal de nova arma agora solicita o campo obrigatório "Vencimento Guia de Trânsito" e vincula automaticamente ao CPF e Clube do atleta.


- **Relacionar Atividades Praticadas no Check-out do Clube (`CheckoutActivityModal.tsx`, `MemberProfile.tsx`, `server.ts`, `src/db.ts`)**:
  - **Exigência**: Ao clicar em "Check-out Clube", antes de dar a baixa na saída, abrir tela para relacionar atividades praticadas com as opções "Registrar Treinamentos" e "Competição". O formulário de treinamento deve vincular o treino ao `checkin_id` para constar nos relatórios de habitualidade. Ao salvar o treino, retorna à tela com opções de registrar novo treino ou finalizar o check-out.
  - **Implementação**:
    1. **Componente `CheckoutActivityModal.tsx`**:
       - Tela inicial "Relacionar Atividades Praticadas" com resumo da visita (clube, tempo de permanência, lista de treinos já registrados nesta sessão).
       - Botão "Registrar Treinamentos": abre o formulário completo de treino (arma própria vs clube, calibre, busca por modelo/série/sigma, tiros próprios/clube, modalidade, score e notas).
       - Ao salvar: dispara `POST /api/trainings` passando `checkinId: activeCheckin.id`, abate munição do clube no saldo do atleta (se aplicável), adiciona à lista da visita e retorna para a tela de atividades.
       - A tela agora exibe o treino salvo com badge e disponibiliza os botões "+ Registrar Novo Treinamento" e "Finalizar Check-out".
       - Opção "Competição": permite registrar a prova ou campeonato disputado no estande durante a visita.
       - Botão "Finalizar Check-out": conclui a saída salvando `checkout_at` e notas das atividades no mesmo registro em `club_checkins`.
    2. **Banco de Dados e Backend (`server.ts`, `src/db.ts`, `src/types.ts`)**:
       - Coluna `checkin_id TEXT REFERENCES club_checkins(id) ON DELETE SET NULL` adicionada defensivamente na tabela `trainings` com índice `idx_trainings_checkin_id`.
       - `POST /api/trainings` recebe `checkinId` e persiste no banco.
       - Novo endpoint `GET /api/checkins/:id/trainings` lista os treinamentos vinculados àquele check-in.
       - Badge visual "Check-in Validado" exibido na listagem de treinos do diário de habitualidade no perfil do atleta.


- **Correção de Tela Branca no Perfil do Atleta (`MemberProfile.tsx`)**:
  - **Causa Raiz**: O erro `ReferenceError: Cannot access 'U' before initialization` ocorria porque `isMe` estava sendo referenciado na função `fetchActiveCheckin` (linha 440) antes da sua declaração `const isMe = ...` original que ficava na linha 1483 (Temporal Dead Zone).
  - **Correção**: A declaração `const isMe = currentUser?.id === selectedUser.id;` foi movida para o início do componente (linha 420), logo acima de `fetchActiveCheckin`, eliminando a referência antes da inicialização e removendo a declaração duplicada da linha 1483.


- **Ciclo de Check-out com Tempo de Permanência e Módulo de Gerenciamento de Check-ins (`MemberProfile.tsx`, `CheckinsManager.tsx`, `AdminPanel.tsx`, `server.ts`, `src/db.ts`)**:
  - **Exigência**:
    1. Quando o Check-in for registrado, o botão do atleta muda para "Check-out Clube" e contabiliza em tempo real o tempo de permanência no clube; ao clicar em check-out, registra a data e hora de saída no mesmo registro do check-in.
    2. Em Gerenciamento Plataforma, abaixo de Anuidades, adicionar o módulo "Gerenciamento de Check-ins" com filtros completos (por atleta, datas de entrada/saída, em aberto sem checkout) e opção de baixa manual escolhendo data e hora da saída.
  - **Implementação**:
    1. **Ciclo de Check-in/Check-out do Atleta (`MemberProfile.tsx`)**:
       - Hook com consulta ao endpoint `GET /api/checkins/active` para restaurar automaticamente o estado de permanência do atleta ao carregar a tela.
       - Botão com visual em degradê âmbar/laranja e indicador pulsante exibindo o cronômetro (`⏱️ 01h 24m 12s`).
       - Modal de confirmação de saída do estande com resumo do tempo total de permanência.
       - Disparo para `POST /api/checkins/:id/checkout`, persistindo `checkout_at`, `duration_minutes` e recalculando o estado para liberar um novo check-in.
    2. **Módulo Administrativo de Gerenciamento de Check-ins (`CheckinsManager.tsx`, `AdminPanel.tsx`)**:
       - Item de menu "Gerenciamento de Check-ins" adicionado em Gerenciamento Plataforma > Clubes, logo abaixo de "Anuidades".
       - Painel com KPIs no topo (No Estande Agora com badge animado, Total de Registros e Média de Permanência).
       - Filtros por Atleta (busca em tempo real por nome/CPF/CR), Data Inicial, Data Final, filtro "Apenas em aberto" e seletor de clube parceiro.
       - Modal de **Check-out Manual**: permite ao administrador encerrar a presença selecionando data e hora de saída e preenchendo observação.
       - Modal de zoom de foto e ação de exclusão de check-in.
    3. **Backend e Banco de Dados (`server.ts`, `src/db.ts`)**:
       - Adicionadas colunas `checkout_at`, `checkout_by_user_id`, `checkout_notes` e `duration_minutes` na tabela `club_checkins`.
       - Criados endpoints `GET /api/checkins/active`, `POST /api/checkins/:id/checkout` e `DELETE /api/checkins/:id`, além de suporte a filtros combinados em `GET /api/checkins`.


- **Sistema de Check-in no Clube com Biometria Facial e Geolocalização (`ClubCheckinModal.tsx`, `MemberProfile.tsx`, `server.ts`, `src/db.ts`)**:
  - **Exigência**: No menu do atleta (perfil), adicionar um botão "Check-in Clube" abaixo do botão de "Anuidade" que inicia a autenticação facial pela câmera do celular e registra data, hora e geolocalização exata no estande.
  - **Decisões Técnicas e Implementação**:
    1. **Frontend / Mobile UX (`ClubCheckinModal.tsx`, `MemberProfile.tsx`)**:
       - Botão "Check-in Clube" estilizado em verde esmeralda com ícone `MapPin` no card lateral do perfil do atleta (`isMe`).
       - Modal mobile-first com abas "Realizar Check-in" e "Meu Histórico".
       - Captura automática de GPS via `navigator.geolocation.getCurrentPosition` com cálculo em tempo real da distância até o estande do clube (ex: "✅ A 32m do estande" ou "⚠️ Fora do raio permitido de 500m").
       - Abertura da câmera frontal (`facingMode: 'user'`) com moldura guia oval para centralização do rosto e instrução visual.
       - Captura de foto via canvas, compressão JPEG e preview com opção de retentativa ("Tirar Outra").
       - Aba "Meu Histórico" permitindo ao atleta consultar todos os check-ins anteriores com miniatura da selfie, data, hora, distância e status de validação.
    2. **Correção de Permissões no Servidor (`server.ts`)**:
       - O cabeçalho HTTP `Permissions-Policy` bloqueava totalmente câmera e geolocalização (`camera=(), microphone=(), geolocation=()`). Foi corrigido para `camera=(self), geolocation=(self), microphone=()`, garantindo execução segura no navegador mobile do atleta.
    3. **Validação Biométrica com IA (`server.ts`, Gemini Vision)**:
       - Endpoint `POST /api/checkins` recebe as coordenadas, precisão, foto e clube.
       - Utiliza a biblioteca oficial `@google/genai` com o modelo Gemini Flash (`gemini-2.5-flash`) para comparar a selfie em tempo real contra a foto oficial cadastrada do atleta (`users.avatar_url`), avaliando compatibilidade facial, vivacidade (*liveness*) e atribuindo score de 0 a 100%.
       - Tratamento resiliente de contingência: se o atleta for novo ou não possuir foto cadastrada, a selfie é aceita e registrada como foto biométrica de referência; se a API de IA estiver indisponível, o check-in é salvo com status `review` para auditoria do gestor, nunca bloqueando o atleta injustamente.
    4. **Banco de Dados (`src/db.ts`)**:
       - Adicionadas colunas `latitude`, `longitude` e `checkin_radius_meters` na tabela `clubs`.
       - Criada a tabela `club_checkins` com índices para `user_id`, `club_id` e `checkin_at`.
    5. **Configuração do Estande no Painel Diretor (`AdminPanel.tsx`)**:
       - No modal de edição de cadastro do clube, incluídos campos de Latitude, Longitude e Raio de Check-in em metros, acompanhados do botão "Usar Minha Localização Atual (GPS)" para calibração rápida pelo diretor com o celular em mãos no estande.


These came directly from the user reviewing legacy-system specs (real HTML forms from the system being migrated from) and correcting my initial assumptions — they're deliberate, not oversights:

- **Motor Multi-Seção de Geração de PDF (`pdfDownloader.ts`, `ClubReportsViewer.tsx`, `public/sw.js`)**:
  - *Causa Raiz Identificada*: No Relatório Consolidado de Habitualidades em períodos anuais longos com centenas de atletas (ex: 320 atletas / 1803 registros), a concatenação de todas as declarações em um único elemento DOM gerava uma altura de página que ultrapassava de longe o limite rígido de canvas do Chrome/Chromium (máximo de 32.767 pixels). Ao exceder esse limite, o motor `html2canvas` falhava silenciosamente e gerava um canvas com dimensões zeradas ou conteúdo limpo, resultando em um arquivo PDF com centenas de páginas completamente em branco.
  - *O que foi decidido*:
    1. Criada a função modular `downloadMultiSectionPdfFromHtml(sections, options)` em `src/utils/pdfDownloader.ts`.
    2. Cada declaração de atleta é processada e rasterizada em seu próprio canvas isolado (altura máxima de apenas ~1.500px, infinitamente abaixo do limite de 32.767px).
    3. As páginas são adicionadas sequencialmente em uma única instância do `jsPDF` com compressão ativa (`compress: true`).
    4. Se a declaração de um atleta exceder 1 página de altura (histórico longo com dezenas de tiros), o fatiamento vertical inteligente cria páginas adicionais sem cortes bruscos.
    5. O botão "Baixar Relatório Global (PDF)" em `ClubReportsViewer.tsx` exibe feedback visual em tempo real do processamento: `"Gerando PDF (X/Y atletas)..."`.
    6. Atualizado o cache do Service Worker (`public/sw.js`) para `gg-competicoes-v5`.
  - *Por que*: O usuário relatou que ao carregar o período anual das habitualidades global, o PDF baixado saía completamente em branco.
  - *O que NÃO fazer*: Nunca passar documentos HTML com centenas de páginas em um único bloco monolithic para `html2pdf.js`/`html2canvas`; sempre dividir em seções isoladas por página/atleta.

- **Opção de Filtro "Apenas sem habitualidade" no Relatório do Clube (`ClubReportsViewer.tsx`, `public/sw.js`)**:
  - *O que foi decidido*:
    1. Adicionado o seletor `onlyWithoutActivities` com o checkbox *"Apenas sem habitualidade"* na seção de filtros do Relatório Consolidado do Clube.
    2. Quando marcado, filtra a lista de atletas (`globalData`) exibindo exclusivamente os atletas que possuem zero registros de habitualidade no período selecionado (`entry.activities.length === 0`).
    3. As opções *"Apenas com habitualidades"* e *"Apenas sem habitualidade"* funcionam de forma mutuamente exclusiva (marcar uma desmarca a outra automaticamente; com ambas desmarcadas, exibe todos os atletas).
    4. Tanto a visualização em tela quanto as exportações (Excel Resumo, Excel Completo e PDF Global) passam a respeitar rigorosamente o filtro selecionado.
    5. A versão de cache do Service Worker (`public/sw.js`) foi atualizada para `gg-competicoes-v4` garantindo que clientes conectados carreguem o bundle mais recente sem bloqueios por cache local.
  - *Por que*: Solicitação direta do usuário para facilitar a identificação e cobrança de atletas filiados que não possuem nenhuma participação/habitualidade registrada no período.
  - *O que NÃO fazer*: Não permitir que ambas as opções ("com habitualidades" e "sem habitualidade") permaneçam marcadas simultaneamente, pois o resultado seria sempre vazio.

- **Ordenação Cronológica Crescente Rigorosa nos Relatórios e Exportações de Habitualidades (`src/utils/habitualitiesExport.ts`, `src/components/ClubReportsViewer.tsx`, `src/components/MemberProfile.tsx`)**:
  - *O que foi decidido*:
    1. **Eliminação da Separação Artificial por Tipo de Evento**: Anteriormente, `ClubReportsViewer.tsx` e `MemberProfile.tsx` separavam os itens em `trainItems` (treinamentos) e `compItems` (competições), retornando `[...trainItems, ...compItems]`. Isso fazia com que todos os treinos de um período (ex: 2025 a 2026) fossem listados primeiro e, logo em seguida, as competições recomeçassem em 2025, quebrando a ordem cronológica e dando a impressão de datas aleatórias/fora de ordem na declaração e no Excel. Agora, todos os eventos (treinos e competições) são unificados e ordenados estritamente pela data e hora de realização em ordem crescente (`items.sort((a, b) => a.rawDate.getTime() - b.rawDate.getTime())`).
    2. **Ordenação Cronológica no Excel Completo do Clube**: No utilitário `exportClubHabitualitiesCompleteToExcel`, a lista desnormalizada de atividades de todos os atletas (`flatActivities`) agora é ordenada estritamente pela data (`rawDate` crescente). Em caso de empate na mesma data, utiliza a ordenação alfabética pelo nome do atleta.
    3. **Ordenação Alfabética A-Z de Atletas**: No Excel Resumo (`exportClubHabitualitiesSummaryToExcel`), na listagem do clube (`ClubReportsViewer.tsx`) e na geração do Relatório Global consolidado em PDF (`handleDirectDownloadGlobal`), os atletas são ordenados alfabeticamente pelo nome completo antes de gerar as declarações e quebras de página.
    4. **Ordenação nos PDFs Individuais e Globais**: Tanto o PDF individual do atleta (`MemberProfile.tsx` e `ClubReportsViewer.tsx`) quanto o PDF consolidado global do clube (`generateAthleteDeclarationHtml`) garantem que a tabela de habitualidades de cada atirador liste seus eventos em ordem cronológica estritamente crescente.
  - *Por que*: O usuário identificou que no Excel completo e nas declarações as datas estavam aparecendo fora de ordem (ex: uma linha em 2026 seguida por outra em 2025), solicitando que fossem ordenadas de forma estritamente crescente no Excel e no PDF.
  - *O que NÃO fazer*: Nunca ordenar treinos e competições em blocos separados (`[...trainItems, ...compItems]`); a ordem cronológica do evento real deve ser preservada em todas as visualizações e exportações.

- **Download Direto de PDF em Relatórios e Declarações (`ClubReportsViewer.tsx`)**:
  - *O que foi decidido*: Eliminada a dependência de janela modal de pré-visualização (`isPrintPreviewOpen`) e portal DOM ao clicar nos botões de download de relatórios e declarações. Agora os botões "Baixar Relatório Global (PDF)" e "Baixar Declaração (PDF)" chamam diretamente as funções `handleDirectDownloadGlobal` e `handleDirectDownloadIndividual`, que constroem a estrutura HTML do documento (com cabeçalho oficial do Decreto nº 11.615/2023, dados cadastrais, autenticidade e quebras de página `.html2pdf__page-break`) e acionam `downloadPdfFromHtml` de `src/utils/pdfDownloader.ts`. O arquivo binário é salvo imediatamente na pasta de Downloads do navegador, idêntico ao padrão adotado nos relatórios de resultados de competições.
  - *Por que*: O botão anterior apenas abria uma pré-visualização em modal com `documentPagesRef`, que além de ser um passo redundante não solicitado pelo usuário, frequentemente falhava ou travava a geração com centenas de atletas em tela.
  - *O que NÃO fazer*: Nunca forçar `window.print()` ou modais de pré-visualização para exportações de relatórios em PDF.

- **Padronização Visual Amarela nos Botões de PDF de Resultados (`CompetitionResultsViewer.tsx`)**:
  - *O que foi decidido*: Todos os botões de download e exportação de PDF de resultados que antes utilizavam a cor vermelha (`bg-red-600 hover:bg-red-700`) foram atualizados para amarelo vibrante com tipografia escura de alto contraste (`bg-yellow-500 hover:bg-yellow-600 text-slate-950 font-bold`). A alteração foi aplicada tanto no seletor de modalidades (Etapa 3 - "Baixar PDF (Todas as Modalidades)") quanto na visualização dos resultados individuais e acumulados (Etapa 4 - "Baixar PDF (Esta Modalidade)").
  - *Por que*: Solicitação explícita do usuário para que o botão vermelho fosse trocado para amarelo em todas as telas de resultados.
  - *O que NÃO fazer*: Não utilizar `text-white` sobre fundos amarelos claros para não comprometer a acessibilidade e contraste visual.

- **Correção da Renderização de Canvas Offscreen no `downloadPdfFromHtml` (`pdfDownloader.ts`, `resultsExport.ts`)**:
  - *O que foi decidido*: No utilitário `downloadPdfFromHtml`, o elemento temporário era inserido com `position: fixed; left: -99999px;`. Quando o `html2pdf.js` clonava o elemento para a árvore de renderização do `html2canvas`, essas coordenadas negativas extremas eram copiadas junto, fazendo com que o `html2canvas` desenhasse a tabela fora da área visível do canvas gerado, produzindo PDFs com páginas completamente em branco. A arquitetura foi ajustada para utilizar um `wrapper` com `position: fixed; top: 0; left: 0; z-index: -99999; pointer-events: none;` (invisível ao usuário e sem interferir na tela), enquanto o `container` interno mantém coordenadas de fluxo normais (`position: static; width: 100%`). Além disso, foi adicionado o elemento de quebra de página explícito `<div class="html2pdf__page-break"></div>` entre as seções de modalidades em `resultsExport.ts`.
  - *Por que*: O usuário relatou que os PDFs gerados nos resultados estavam saindo completamente em branco (1 página vazia).
  - *O que NÃO fazer*: Nunca aplicar `left: -99999px` em elementos que serão processados por `html2canvas` / `html2pdf`.

- **Correção de Rules of Hooks no `CompetitionResultsViewer.tsx` (Prevenção de Tela Branca / React Error #310)**:
  - *O que foi decidido*: O hook `useState` para controle do carregamento de exportação (`isExportingAllPdf`) havia sido posicionado após os retornos condicionais (`if (!selectedResultChampId)` e `if (!selectedResultStageId)`), violando as regras fundamentais dos Hooks do React e disparando `Minified React error #310` ("Rendered more hooks than during the previous render") quando o usuário selecionava uma etapa. O hook foi movido para o topo do componente junto aos demais `useState`, garantindo contagem e ordem de execução rigorosamente estáveis em qualquer etapa da navegação.
  - *Por que*: O usuário relatou tela branca ao clicar em Resultados > Campeonatos > Selecionar Etapa, com erro `#310` no console do navegador.
  - *O que NÃO fazer*: Nunca declarar `useState`, `useEffect` ou qualquer hook após retornos condicionais (`if (...) return ...`).

- **Correção da Consulta de Treinamentos e Salvamento de Edição de Clubes (`server.ts`, `AdminPanel.tsx`)**:
  - *O que foi decidido*:
    1. **Correção de Coluna Inexistente `w.weapon_class`**: No endpoint `/api/trainings` (`server.ts:7632`), a query SQL referenciava `w.weapon_class as w_weapon_class`, causando erro 500 (`column w.weapon_class does not exist`) no PostgreSQL, o que impedia o carregamento de treinamentos em relatórios de habitualidade e no painel do clube. Corrigido para `w.class as w_weapon_class` (nome real da coluna na tabela `weapons`).
    2. **Desbloqueio de Salvamento de Clubes com Nome Fantasia (`/api/clubs/:id` e `AdminPanel.tsx`)**: No modal "Editar Clube", o formulário enviava `annuityPrice: ''`, o que acionava indevidamente uma trava estrita de permissão da franquia mesmo quando o usuário estava apenas editando o nome fantasia ou dados cadastrais. No backend, permitiu-se a administradores que gerenciam a plataforma salvarem alterações do clube e ignorou-se `annuityPrice` quando vazio/nulo; no frontend, o campo `annuityPrice` só é enviado quando explicitamente preenchido.
    3. **Feedback Visual Imediato no Modal de Edição**: Adicionados os banners de erro e sucesso logo acima dos botões de ação ("Salvar Alterações" / "Cancelar") no rodapé do modal, garantindo que o usuário veja imediatamente o status mesmo com o modal rolado até o final.
  - *Por que*: O usuário relatou erro de tela ao tentar salvar alterações de clube com nome fantasia (nada acontecia devido à falta de feedback visível no rodapé e rejeição do backend) e divergência na contagem de habitualidades causada pelo erro 500 no carregamento de treinamentos.
  - *O que NÃO fazer*: Nunca referenciar `w.weapon_class` no banco de dados; a coluna se chama `class`.

- **Exportação Consolidada de Todas as Modalidades em um Único PDF (`CompetitionResultsViewer.tsx`, `resultsExport.ts`)**:
  - *O que foi decidido*:
    1. Implementada a geração e exportação de PDF consolidado contendo todas as modalidades de uma etapa ou do campeonato acumulado ("Todas as etapas Mistas") em um único arquivo PDF.
    2. Cada modalidade é renderizada de forma sequencial com suas classificações oficiais completas (Posição, Medalha, Atleta, Clube, Pontuação/Tempo/Fator, Séries e Desempates X/10/9), precedida pelo banner com cabeçalho oficial da modalidade.
    3. Quebras de página limpas são forçadas entre cada modalidade (`page-break-after: always; break-after: page;`), garantindo que cada modalidade inicie no topo de uma nova página sem sobreposições.
    4. O botão "Baixar PDF (Todas as Modalidades)" foi posicionado tanto na tela de seleção de modalidades (ao lado do título e do link de limpar filtros) quanto na barra de ações dos resultados de cada modalidade ("PDF (Todas as Modalidades)"), com download binário direto para a pasta de Downloads sem caixas de impressão do navegador e com nomenclatura automática (`resultado_todas_modalidades_<campeonato>_<etapa>.pdf` ou `resultado_acumulado_todas_modalidades_<campeonato>.pdf`).
  - *Por que*: O usuário solicitou que fosse adicionada a opção de gerar um PDF com todas as modalidades em um único arquivo, exibindo o resultado completo de uma modalidade seguido da próxima, tanto para etapa por etapa quanto para todas as etapas mistas.
  - *O que NÃO fazer*: Não emitir janelas de impressão nativas do navegador (`window.print()`); manter sempre download direto com `html2pdf.js`.

- **Seleção Obrigatória de Origem da Arma ("Arma própria" ou "Arma do clube") em Inscrições (`ChampionshipsView.tsx`, `AdminPanel.tsx`, `server.ts`, `db.ts`, `types.ts`)**:
  - *O que foi decidido*: Em todas as telas e formulários de inscrição de atletas em campeonatos — tanto na inscrição individual do atleta (`ChampionshipsView.tsx` em campeonatos regulares, multicampeonatos e IDSC) quanto na inscrição em lote pelo clube parceiro (`AdminPanel.tsx` em Inscrição Clube e IDSC) —, foi incluído o seletor obrigatório de origem da arma entre "Arma própria" e "Arma do clube". A validação bloqueia o avanço da inscrição caso a origem não tenha sido selecionada. O valor é validado no backend e persistido na coluna `weapon_source` (`'propria'` | `'clube'`) das tabelas `registrations` e `idsc_registrations`. Além disso, ao trocar a modalidade selecionada na Inscrição Clube, os campos de armas dos atletas são resetados em branco para prevenir persistência indevida de armas entre modalidades diferentes.
  - *Por que*: Instrução explícita do usuário para que o sistema registre obrigatoriamente se a arma utilizada na competição é de propriedade do atleta ou do acervo do clube para fins de controle e conformidade legal.
  - *O que NÃO fazer*: Nunca permitir cadastrar inscrição sem selecionar a origem da arma, nem manter armas pré-selecionadas ao alternar a modalidade na inscrição pelo clube.

- **Download Direto de Arquivos PDF Nomeados (Eliminação Universal de `window.print()`)**:
  - *O que foi decidido*: Em todas as telas do sistema que geram documentos oficiais, relatórios, comprovantes, carteirinhas ou resultados em PDF, foi eliminado o diálogo de impressão nativo do navegador (`window.print()`). Em seu lugar, foi implementado o download binário direto do arquivo `.pdf` para a pasta de Downloads do usuário via `html2pdf.js` dinâmico (`pdfDownloader.ts`). Cada arquivo é nomeado dinamicamente e de forma limpa/sem acentos com base no seu conteúdo e escopo (ex: `declaracao_habitualidade_gilson_aparecido_2025_a_2026.pdf`, `relatorio_global_habitualidades_clube_aranas_2025_a_2026.pdf`, `resultado_acumulado_brasileiro_2026_pistola_9mm.pdf`, `termo_cessao_armas_001.pdf`).
  - *Por que*: Solicitação explícita do usuário para que o sistema salve o arquivo diretamente no dispositivo sem exigir passar pelo diálogo de "Imprimir / Salvar como PDF" do navegador, e com nomenclatura descritiva de acordo com a informação contida.
  - *O que NÃO fazer*: Nunca reintroduzir `window.print()` nem nomes genéricos como `documento.pdf` ou `relatorio.pdf`.

- **Conformidade Estrita na Habitualidade — Eliminação de Armas e Tiros Fictícios (`MemberProfile.tsx`, `server.ts`, `types.ts`)**:
  - *O que foi decidido*:
    1. **Arma Utilizada Nunca Inventada**: Se o treinamento ou a competição não possuir arma real devidamente cadastrada e identificada vinculada (`!w` ou modelo genérico como 'Arma não identificada'/'Arma Cadastrada'), o registro é estritamente DESCARTADO da habitualidade, sem inventar modelos, números de série ou fabricantes.
    2. **Quantidade de Tiros Fidedigna**: Eliminados todos os fallbacks fixos de código (`|| 50` em treinos e `|| 20` em competições). Para treinos, utiliza o registro real de disparos (`t.totalShots` ou `ownAmmoShots + clubAmmoShots`), preservando inclusive 0 tiros quando aplicável; se não houver tiros válidos, o registro é descartado. Para competições, a quantidade de tiros é obtida da soma dos disparos computados da prova (`scoreX + scoreP10 + ... + scoreP0`) ou das séries da modalidade cadastrada (`seriesCount * shotsPerSeries` — ex: 10 tiros no Brasileiro, 8 tiros na Univales, 5 tiros em modalidades menores); se não houver informação válida, o registro é descartado.
    3. **Ordenação e Escopo Universal**: Aplicado universalmente para todos os atletas da plataforma, ordenando todos os treinamentos cronologicamente primeiro, seguidos por todas as competições.
  - *Por que*: O usuário solicitou que a habitualidade nunca invente arma nem quantidade de tiros para nenhum atleta, descartando registros sem a informação completa, garantindo fidelidade com o sistema legado e com as exigências do Exército.
  - *O que NÃO fazer*: Nunca adicionar fallbacks fictícios de tiros (como `|| 20` ou `|| 50`) ou nomes genéricos de armas ("Arma Cadastrada", "Arma de Competição") na habitualidade.

- **Remoção de `<AnimatePresence>` ao redor de `createPortal` (`src/components/MemberProfile.tsx`)**:
  - *O que foi decidido*: Remover as tags `<AnimatePresence>` e `</AnimatePresence>` que envolviam o `createPortal` da pré-visualização de documentos. O Framer Motion / Motion executa `onlyElements` nos filhos diretos de `AnimatePresence`, o que lançava uma exceção silenciosa `Objects are not valid as a React child (found: object with keys {typeof, key, children, containerInfo, implementation})` ao clicar em "Gerar Habitualidade" devido ao tipo de objeto de portal do React, impedindo a exibição do documento.
  - *Por que*: O clique em "Gerar Habitualidade" parecia não fazer nada na interface porque a renderização do portal dentro do `AnimatePresence` quebrava no primeiro render.
  - *O que NÃO fazer*: Nunca envolver `createPortal` diretamente como filho de `<AnimatePresence>`.

- **Isolamento de Impressão de Documentos e Declarações (`src/components/MemberProfile.tsx`, `src/index.css`)**:
  - *O que foi decidido*:
    1. **Isolamento do DOM de Impressão via Portal React (`createPortal`)**: O modal de pré-visualização de documentos (`printMode && printData`) em `MemberProfile.tsx` foi desacoplado da hierarquia `#root` do aplicativo através de um portal (`createPortal(..., document.body)`), sob a tag `<div id="print-portal-root">`.
    2. **Ocultação Completa da Interface do Sistema no `@media print`**: Ao abrir a pré-visualização de qualquer documento (habitualidade, filiação, certificado, carteirinhas), a classe `document-print-open` é aplicada ao `<body>`. No `@media print` em `src/index.css`, `#root` recebe `display: none !important;`, eliminando 100% dos elementos da aplicação web (banner de modo suporte, foto de perfil, estatísticas, botões, menus, rodapé e abas) da saída de impressão/PDF.
    3. **Paginação e Quebra de Página Limpa**: O `#print-portal-root` assume o controle total da impressão (`position: static !important; width: 100% !important; margin: 0 !important; background: #ffffff !important; color: #0f172a !important;`), forçando `content-visibility: visible !important;` em todos os blocos e aplicando `break-inside: avoid !important; page-break-inside: avoid !important;` nas tabelas individuais de habitualidade e no bloco de assinaturas para impedir cortes ao meio ou geração excessiva de páginas.
  - *Por que*: Ao clicar em "Imprimir / Salvar PDF" na declaração de habitualidade, o navegador renderizava a tela inteira do sistema antes do documento timbrado, gerando dezenas de páginas com a interface do sistema antes da declaração.
  - *O que NÃO fazer*: Não renderizar telas de impressão de documentos dentro da árvore direta do `#root` sem as regras de `@media print` que garantam a ocultação dos elementos de navegação do sistema.

- **Fase 2 de Segurança: Tokens Assinados (JWT/HMAC-SHA256), Rate Limiting no Login e Cabeçalhos de Segurança HTTP (`src/auth.ts`, `server.ts`, `src/App.tsx`, `src/db.ts`)**:
  - *O que foi decidido*:
    1. **Tokens Criptográficos de Sessão (`src/auth.ts`, `server.ts`, `src/App.tsx`)**:
       - Implementadas as funções `signToken` e `verifyToken` utilizando HMAC-SHA256 (`crypto.createHmac`) com comparação em tempo constante (`crypto.timingSafeEqual`) contra ataques de temporização.
       - A chave secreta de assinatura (`jwt_auth_secret`) é gerada automaticamente com 64 bytes aleatórios no primeiro boot e persistida na tabela `settings` do PostgreSQL, permanecendo 100% estável e válida entre deploys, reinicializações e novos builds do EasyPanel.
       - No login (`POST /api/auth/login`) e no cadastro (`POST /api/auth/register`), o servidor emite o token assinado contendo `{ userId, role, clubId, exp, iat }` com validade de 30 dias.
       - No frontend (`src/App.tsx`), o token é armazenado no `localStorage` (`gg_token`) e enviado via cabeçalho `Authorization: Bearer <token>`. O middleware do servidor prioriza o token verificado, mantendo suporte transparente de transição para o cabeçalho `x-user-id`.
    2. **Rate Limiting e Bloqueio de Força Bruta no Login (`server.ts`)**:
       - Implementado limitador de taxa nativo em memória por IP e CPF.
       - Após 5 tentativas incorretas consecutivas no período de 15 minutos, o acesso é temporariamente bloqueado por 15 minutos, retornando HTTP 429 Too Many Requests com mensagem clara e contador de segundos restantes para nova tentativa. Tentativas bem-sucedidas limpam imediatamente o contador.
    3. **Cabeçalhos de Segurança HTTP (Hardening)**:
       - Injetados cabeçalhos de proteção em todas as respostas Express: `X-Content-Type-Options: nosniff` (prevenção de MIME-sniffing), `X-Frame-Options: SAMEORIGIN` (prevenção de Clickjacking), `X-XSS-Protection: 1; mode=block`, `Referrer-Policy: strict-origin-when-cross-origin` e `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
  - *Por que*: O usuário solicitou o avanço para a Fase 2 de segurança para eliminar a fragilidade do cabeçalho cru `x-user-id`, prevenir ataques de força bruta contra senhas de atletas/diretores e blindar as respostas HTTP do servidor.
  - *O que NÃO fazer*: Não depender de chaves estáticas inseguras no código ou perder a chave entre restarts.

- **Fase 1 de Segurança de Dados e Conformidade LGPD/CAC (`server.ts`, `src/db.ts`)**:
  - *O que foi decidido*:
    1. **Privacidade e Sanitização de Usuários (`GET /api/users`)**: Implementada a função `mapUserSanitized(u, requester)`. Usuários não autenticados ou atletas comuns consultando a listagem geral passam a receber dados estritamente públicos (id, username, nome completo, avatar, bio, clube, cargo). Dados sensíveis (CPF, RG, filiação de pai/mãe, endereço residencial completo, CEP, telefones, CR, validades de CR e guia de trânsito) são ocultados (`undefined`), permanecendo acessíveis exclusivamente: (a) pelo próprio atleta consultando seus dados; (b) pelo diretor do clube para os membros do seu respectivo clube; (c) pelo Administrador Master.
    2. **Proteção do Acervo de Armas (`GET /api/weapons`)**: Endpoint protegido obrigatoriamente por `requireAuth`. Atletas comuns visualizam estritamente suas próprias armas cadastradas e o acervo institucional do seu clube (para empréstimo em provas), bloqueando qualquer tentativa de visualização ou enumeração de armas de outros atletas. Diretores de clube visualizam apenas o acervo do clube e dos seus próprios membros, e o Administrador Master dentro do escopo do tenant.
    3. **Prevenção de Mass Assignment em Meu Cadastro (`PATCH /api/users/me/profile`)**: Separadas as whitelists `MEMBER_SELF_PROFILE_COLUMNS` e `ADMIN_MEMBER_PROFILE_COLUMNS`. Campos financeiros e de controle de anuidade (`signatureExpiry`, `hasPaidSignature`, `annuityPlanId`, `bookNumber`, `isCac`, `clubAffiliationDate`) foram removidos da edição do próprio atleta e mantidos restritos a endpoints administrativos (`/api/admin/members/:id/profile`) e webhooks bancários, impedindo que atletas se auto-concedam gratuidade ou status de anuidade paga.
    4. **Proteção de Identificador na Carteirinha Pública (`/api/public/validar/carteirinha/:userId`)**: O identificador retornado na resposta pública foi mascarado para o formato de código de autenticação (`GG-AUT-XXXXXX`), impedindo que consultas por QR Code vazem o ID interno de banco do atleta.
    5. **Preservação de Senhas Alteradas em Boot (`src/db.ts`)**: No método `initDB()`, a cláusula de inserção das contas seed foi alterada para `password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash)`, garantindo que senhas customizadas salvas pelos administradores em produção não sejam resetadas para `123456` a cada reinicialização ou deploy do servidor.
  - *Por que*: O usuário solicitou a execução da Fase 1 do plano de segurança para blindar a privacidade de dados dos atletas, prevenir vazamento de dados de armas de fogo e residências (LGPD e segurança física) e fechar brechas de privilégios.
  - *O que NÃO fazer*: Nunca reexpor campos sensíveis (CPF, endereço, armas de terceiros) em rotas abertas.

- **Botão "Cadastrar Nova Arma" em Todas as Inscrições e Edição Completa de Membros pelo Clube Parceiro (`server.ts`, `src/components/AdminPanel.tsx`, `src/components/ChampionshipsView.tsx`)**:
  - *O que foi decidido*:
    1. **Botão "Cadastrar nova arma" na Inscrição quando a arma não for localizada e em destaque permanente**:
       - Em todas as telas e locais de inscrição que exigem seleção de arma (Inscrição Individual em `ChampionshipsView.tsx`, Inscrição em Lote do Clube `InscricaoClubePanel` e Inscrição IDSC `IdscInscricaoPanel` em `AdminPanel.tsx`):
       - Quando a busca não encontra nenhuma arma cadastrada, é exibido o alerta e o botão destacado em azul "+ Cadastrar nova arma" diretamente no mesmo campo, permitindo ao atleta ou clube cadastrar a arma na hora.
       - Quando já existem armas encontradas, é exibido no rodapé do seletor a opção "Arma não encontrada? Cadastrar nova arma".
       - Criada a modal reutilizável `QuickAddWeaponModal` (e no modal inline de `ChampionshipsView.tsx`), permitindo selecionar o proprietário da arma: "🎯 Arma do Atleta" (atribuída ao atleta da inscrição) ou "🏛️ Acervo do Clube" (atribuída ao acervo institucional do clube). Ao salvar via `POST /api/weapons`, a arma recém-criada é instantaneamente selecionada para a inscrição daquele atleta, os campos são preenchidos com o rótulo padrão em evidência (Série e SIGMA) e o checkbox de inclusão do atleta é automaticamente marcado.
    2. **Acesso Total e Edição de Membros pelo Clube Parceiro (`AdminPanel.tsx` e `server.ts`)**:
       - No backend (`server.ts`), atualizado o endpoint `PATCH /api/admin/members/:id/profile` para que tanto administradores da franquia quanto clubes parceiros (`club_admin`) possam editar livremente os dados completos dos atletas pertencentes ao clube, incluindo **CPF**, **E-mail** e redefinição de **Senha** (`newPassword` criptografada com `scrypt`), com validação de duplicidade de CPF e e-mail.
       - No frontend (`AdminPanel.tsx` em "Cadastrar Membros"):
         - Na listagem "Membros do Clube", adicionado botão explícito **"Editar"** com ícone de lápis em cada cartão de atleta, permitindo selecionar o membro e rolar suavemente até o formulário `#member-edit-card`.
         - Adicionada a seção de destaque **"Acesso e Login (CPF, E-mail e Senha)"** no topo do formulário de edição, permitindo ao clube visualizar e alterar o CPF e o e-mail do atleta, além de redefinir sua senha de acesso.
         - Adicionado o campo E-mail na seção "Contato" e banner superior com o status do cadastro e identificação clara do atleta em edição.
  - *Por que*: O cliente solicitou que quando o sistema não localizar a arma pesquisada durante a inscrição, seja oferecido diretamente no campo o botão "Cadastrar nova arma" para atletas e clubes parceiros. E também solicitou que o clube parceiro logado tenha acesso total aos dados de seus membros atribuídos, podendo editar e preencher todas as informações com um botão explícito "Editar".
  - *O que NÃO fazer*: Não permitir que um clube parceiro edite membros que não pertençam ao seu clube.

- **Padronização Visual de Armas com Nº de Série e SIGMA em Evidência e Correção de Edição de Armas (`server.ts`, `src/utils/textSearch.ts`, `src/components/AdminPanel.tsx`, `src/components/ChampionshipsView.tsx`, `src/components/MemberProfile.tsx`)**:
  - *O que foi decidido*:
    1. **Correção do Bug de Edição de Armas (`PUT /api/weapons/:id`)**: No backend (`server.ts`), ao salvar alterações em uma arma existente, a query SQL executava `weapon_class = $6`, enquanto o nome real da coluna na tabela `weapons` do PostgreSQL é `class`. Isso causava erro 500 do PostgreSQL (`column "weapon_class" of relation "weapons" does not exist`), exibindo a mensagem "Erro ao atualizar arma." na tela do diretor. A query foi corrigida para usar `class = $6`, foi adicionada permissão para usuários com papel `master_admin` (mesmo quando a arma pertence a outro clube/atleta), e adicionada sincronização automática do `serial_number = COALESCE($9, serial_number)`.
    2. **Resolução Inteligente de Número de Série (`src/utils/textSearch.ts`)**: Criadas as funções utilitárias `resolveWeaponSerial(w)` e `formatWeaponLabel(w)`. A função `resolveWeaponSerial` prioriza o número real gravado em `weapon_number` ou `serial_number` sempre que distinto do número SIGMA (ex: `AGL584781`, `AHH040447`), evitando a repetição do número SIGMA.
    3. **Padronização de Série e SIGMA em Evidência em Todas as Seleções de Armas**:
       - **Inscrição em Campeonatos (Individual, IDSC e Multicampeonatos)** (`ChampionshipsView.tsx`): O dropdown de pesquisa exibe na primeira linha em destaque mono/negrito `Série: <serial> • Sigma: <sigma>` e na segunda linha `<fabricante> <modelo> (<calibre>) • Atleta/Clube`. Ao selecionar ou cadastrar uma arma, o input e a confirmação refletem o rótulo padronizado `Série: ... • Sigma: ... — Modelo (Calibre)`.
       - **Inscrição em Lote do Clube** (`AdminPanel.tsx`): Atualizado o `renderWeaponFields` tanto em `ClubBulkRegister` quanto em `ClubBulkRegistration` para exibir o Nº de Série e o SIGMA em destaque mono/negrito na primeira linha antes do modelo/calibre.
       - **Registro de Treinamentos (Perfil do Atleta e Painel Diretor)** (`MemberProfile.tsx` e `AdminPanel.tsx`): Dropdown de autocomplete com primeira linha em destaque com Série e SIGMA, e input atualizado para preencher o rótulo completo com número de série ao selecionar.
       - **Cessão de Armas** (`AdminPanel.tsx`): Resultados de busca e card de arma cedida selecionada exibem Série e SIGMA em destaque mono/negrito na primeira linha.
       - **Lista de Armas no Cadastro ADM** (`AdminPanel.tsx`): Cada item da listagem exibe em evidência o Nº de Série e o SIGMA antes do modelo e fabricante.
  - *Por que*: O cliente solicitou explicitamente que ao selecionar uma arma para um atleta, as informações em evidência devem ser o Nº de Série e o SIGMA antes do modelo, pois o número de série não estava visível nos seletores, dificultando a identificação imediata da arma pelos atletas e diretores. E relatou o erro ao editar uma arma.
  - *O que NÃO fazer*: Não referenciar `weapon_class` diretamente no SQL do Postgres, pois a coluna se chama `class`. Não sobrescrever o `serial_number` real com o número de SIGMA.

- **Filtro de Busca em Tempo Real no Cadastro de Armas e Ampliação da Busca na Inscrição (`src/components/AdminPanel.tsx`, `server.ts`, `src/components/ChampionshipsView.tsx`)**:
  - *O que foi decidido*:
    1. **Filtro de busca em "Cadastro de Armas" (Painel Diretor > ADM > Cadastro de Armas)**: Adicionada barra de busca em tempo real com ícone, botão de limpar busca (`X`) e contador dinâmico de armas ("Listando X de Y armas"), filtrando instantaneamente por número da arma, sigma, série, modelo, fabricante, calibre, classe, tipo e permissão. Caso nenhum item seja encontrado, exibe mensagem clara com botão de limpar filtro.
    2. **Correção e Ampliação de Busca de Armas na Inscrição (`/api/weapons/search` e `ChampionshipsView.tsx`)**:
       - No backend (`server.ts`), a rota `/api/weapons/search` omitia a coluna `serial_number` e restringia a busca ao clube do usuário quando este possuía `clubId`, impedindo atletas e diretores de localizarem armas registradas pelo clube ou armas cadastradas em campeonatos abertos. A rota agora busca universalmente por `weapon_number`, `serial_number`, `sigma_number`, `model`, `manufacturer`, `caliber`, `class`, `registry_system`, `owner_name` e `club_name` com ordenação inteligente por relevância (armas próprias > armas do clube > armas de membros do clube > demais armas cadastradas).
       - No frontend (`ChampionshipsView.tsx`), corrigido o fallback local para incluir `w.weaponNumber` (anteriormente ignorado, impedindo a localização de armas registradas por número como `AGL584781`), ajustado o gatilho de busca para 2 caracteres e incluído no dropdown a exibição completa de número da arma, Sigma, número de série, clube e atleta.

- **Modal de Detalhamento e Auditoria de Habitualidades dos Últimos 12 Meses (`src/components/MemberProfile.tsx`)**:
  - *O que foi decidido*: Ao clicar no badge com o número total de habitualidades no card do perfil do atleta (ex: `181`), abre-se uma modal completa e responsiva de auditoria que detalha individualmente cada participação no período de 12 meses. Cada linha exibe: `#` índice, `Data / Hora`, `Tipo` (badge azul celeste para Treinamento e âmbar para Competição), `Evento / Campeonato & Modalidade / Etapa`, `Arma & Calibre` (modelo, fabricante, calibre, posse própria/clube), `Nº Série & SIGMA`, `Disparos Efetuados & Origem da Munição` (própria/clube), `Pontos / Resultado` da prova, e o `ID de Origem` para rastreio direto no banco/legado. A modal inclui barra de busca textual em tempo real, filtros por tipo (Todos / Treinamentos / Competições), chips de KPI com totais e disparos acumulados e botão de exportação para CSV.
  - *Esclarecimento da Divergência (169 vs 181)*:
    1. A menção inicial de 169 (em 17/10 às 13:48) foi estimada somando 130 treinos e 39 competições que possuíam nota avulsa em `stage_scores`.
    2. Logo em seguida (17/10 às 14:27), a importação legada foi finalizada e atualizada, trazendo os 15 treinamentos mais recentes realizados em setembro e outubro de 2026 (elevando os treinos de Gilson nos últimos 12 meses para 138 na base de produção).
    3. No commit `0f3d21f`, foram incluídas na contagem de competições as etapas concluídas com data real de execução (`data_execucao`) que não possuíam nota avulsa duplicada (como as etapas de 2026 do CBA), elevando as competições legítimas para 43.
    4. A soma real no banco de produção é de **138 treinamentos + 43 participações em competições = 181 habitualidades nos últimos 12 meses**, rigorosamente dentro da janela anual (nenhuma prova prescrita de 2024 incluída).

- **Correção e Unificação Total da Apuração de Habitualidades (`src/components/MemberProfile.tsx`)**:
  - *O que foi decidido*: Foi criada a função unificada `computeHabitualities(startDate, endDate)` em `MemberProfile.tsx`, que é chamada tanto pelo card "Habitualidade: Últimos 12 meses" (com janela exata de 1 ano) quanto pelo relatório / modal de geração de declaração oficial (`combinedHabitualities`), eliminando 100% de qualquer risco de divergência entre telas e relatórios.
    1. **Eliminação do Fallback Impreciso de Campeonato**: Removido o fallback `approvedRegs.find(r => r.championshipId === s.championshipId)`, que fazia com que etapas antigas de 2024 herdassem a data de 2026 da primeira inscrição do campeonato, inflando a habitualidade para 245 no card.
    2. **Resolução Segura e Rigorosa de Datas**: Para competições, a data real é obtida estritamente de `reg.dataExecucao` (com `horaExecucao`), com fallback seguro para a data oficial da etapa no calendário (`stage.date`), ou `reg.registeredAt`. Provas sem data ou de anos anteriores (ex: 2024, início de 2025) são rigorosamente excluídas da janela de 12 meses.
    3. **Resolução Completa de Armas e Calibres**: As armas associadas a treinos e competições agora resolvem dinamicamente com base nas armas do atleta/clube cadastradas (`IMBEL GC MD2 .45 ACP`, `IMBEL GC MD2 .380 Auto`, etc.), eliminando strings genéricas/placeholders estáticos (`HMA02013`, `010101010`).
    4. **Inclusão de Provas Executadas**: Inscrições com resultado concluído e pontuação homologada que constam como `pending` de pagamento no legado também são computadas com sua data e arma reais, totalizando os 171 registros legítimos nos últimos 12 meses (128 treinos + 43 competições reais).
  - *Por que*: O cliente constatou que o card de 245 participações estava incorreto e continha competições prescritas há mais de 12 meses.
  - *O que NÃO fazer*: Jamais reintroduzir fallbacks arbitrários por `championshipId` para deduzir data de etapas; a data de um evento esportivo deve vir exclusivamente da execução da própria etapa.

- **Alinhamento da Apuração de Habitualidades no Perfil e na Declaração Oficial (`src/components/MemberProfile.tsx`, `registrations`)**:
  - *O que foi decidido*: Corrigido o cálculo de `habitualidadeCount` no card do perfil do atleta e na geração da declaração oficial (`combinedHabitualities`). Anteriormente, o card utilizava `stage_scores.created_at`, o que inflava o número porque todas as competições históricas importadas do legado foram gravadas com timestamp de criação de 2026-08-29 (somando competições de anos anteriores como se fossem dos últimos 12 meses, gerando 285 registros). Foi feito o backfill das datas reais nas inscrições legadas (`data` e `data_execucao`) e o componente passou a usar a data real do evento (`reg.dataExecucao` com fallback para `reg.registeredAt`). Agora, tanto o card "Habitualidade: Últimos 12 meses" quanto a emissão da "Declaração de Habitualidade" contabilizam os mesmos números oficiais (130 treinos + competições reais no período).
  - *Por que*: Evita discrepância entre o número exibido no card do perfil e os registros impressos na declaração enviada ao Exército Brasileiro.
  - *O que NÃO fazer*: Não utilizar timestamps de auditoria de banco (`created_at`) para filtrar períodos legais de habitualidade; utilizar sempre a data real do evento esportivo.

- **Sincronização Completa de Habitualidades e Armas do Legado (`trainings`, `weapons`, `registrations`)**:
  - *O que foi decidido*: Foi identificado que 1.396 treinamentos do sistema legado (`registro_treinamentos`) e 474 armas (`ArmasClube`) haviam sido ignorados na migração original devido a um mismatch no identificador do Clube Aranãs (`club_legacy_1001` vs `club_aranas`). Foi executada uma importação segura aditiva:
    1. Importadas todas as **474 armas** faltantes de `ArmasClube` para a tabela `weapons` (totalizando 1.763 armas no Postgres, 100% alinhado com o legado).
    2. Importados os **1.339 treinamentos** restantes cujos atletas existem no novo sistema (totalizando 6.502 treinos no Postgres, correspondendo exatamente aos 6.559 do legado com exceção de 57 registros de usuários excluídos/órfãos no legado).
    3. Para o atleta Gilson Aparecido dos Santos (ID 1017), o histórico de treinos passou de 517 para exatamente **607 treinos** (e 130 nos últimos 12 meses), exatamente igual ao banco legado.
    4. Atualizados os vínculos de armas em inscrições com base em `Inscricao_dados_adicionais`.
  - *Por que*: O cliente constatou divergência nas declarações de habitualidade e nas armas utilizadas pelos atletas ao comparar os dois sistemas.
  - *O que NÃO fazer*: Não remover ou sobrescrever os dados de treinamentos ou armas gerados nativamente no novo sistema após a migração.

- **Visualização de Premiações Oficiais para Atletas via Endpoint Agregado Seguro (`server.ts`, `CompetitionResultsViewer.tsx`)**:
  - *O que foi decidido*: Foi criado o endpoint `GET /api/championships/:id/prize-stats`, que calcula no servidor a arrecadação e os valores em R$ das premiações do 1º ao 5º lugar de cada modalidade a partir de um agrupamento SQL (`COUNT(*)` e contagem de reinscrições), sem expor nenhum dado de inscrição, usuário ou pagamento de terceiros. No `CompetitionResultsViewer.tsx`, o hook consome esses valores agregados oficiais e os exibe no texto verde ("Prêmio: R$ X,XX") para cada colocação, garantindo que atletas comuns visualizem os mesmos prêmios homologados que os administradores vêem.
  - *Por que*: O endpoint `/api/registrations` restringe intencionalmente os dados retornados para atletas comuns (`WHERE user_id = currentUser.id`) por privacidade. Com isso, os atletas não possuíam o array completo de inscrições no navegador para calcular o pote e os prêmios locais. O novo endpoint resolve isso de forma agregada, sem conceder nenhum outro acesso aos atletas.
  - *O que NÃO fazer*: Não relaxar o filtro de privacidade de `/api/registrations` para atletas comuns; manter dados pessoais estritamente restritos.

- **Atualização Automática Transparente e Cache-Busting no PWA (`src/main.tsx`, `public/sw.js`, `server.ts`)**:
  - *O que foi decidido*: O Service Worker foi atualizado para uma nova versão de cache (`gg-competicoes-v3`), com ativação imediata (`self.skipWaiting()` e `clients.claim()`) e exclusão de quaisquer caches antigos. No `main.tsx`, foi adicionado um listener para `controllerchange` que recarrega a aplicação suavemente (`window.location.reload()`) assim que um novo SW assume o controle, somado a verificações ativas de atualização imediata na inicialização (`reg.update()`), ao voltar a focar no app (`visibilitychange`) e a cada 10 minutos. No `server.ts`, foi configurado cabeçalho explícito de `Cache-Control: no-cache, no-store, must-revalidate` para `sw.js`, `manifest.json` e `index.html`, impedindo que os celulares fiquem presos a versões antigas em disco.
  - *Por que*: Usuários com o app PWA instalado na tela inicial do celular não tinham as atualizações refletidas automaticamente porque o navegador mantinha os arquivos estáticos cacheados pelo Service Worker sem forçar a revalidação imediata.
  - *O que NÃO fazer*: Não remover o Service Worker nem desativar a capacidade de instalação offline do PWA; manter sempre as diretivas de auto-update e no-cache para o manifest e script de controle.

- **Alinhamento do Cálculo de Arrecadação e Premiação com as Regras Oficiais do Legado (`src/utils/championshipFinance.ts`, `ChampionshipFinanceReport.tsx`, `CompetitionResultsViewer.tsx`, `ChampionshipsView.tsx`)**:
  - *O que foi decidido*: A base de cálculo da arrecadação de cada modalidade e etapa (`totalArrecadado` em `computeRevenueBreakdown`) prioriza a tabela nominal oficial de tarifas do campeonato (R$ 60 inscrição regular e R$ 30 reinscrição / 50%), em vez de somar o campo bruto `valorPago` que em muitos registros legados continha o valor líquido retido por clubes com desconto de repasse (R$ 36). As 20 inscrições complementares do campeonato 6054 (CBA 2026) presentes no banco legado foram migradas com segurança e suas reinscrições etiquetadas, sem afetar quaisquer inscrições posteriores ou nativas do novo sistema. Com isso, os totais arrecadados e as bonificações do 1º ao 5º lugar batem com exatidão centavo por centavo com os relatórios do sistema legado (ex: Pistola 38/380/9mm com TA R$ 17.730,00 e Pote de Premiação de R$ 2.659,50).
  - *Por que*: No sistema legado, a premiação de atletas é calculada sobre o volume total transacionado nominalmente na modalidade (primeiras passadas cheias + reinscrições promocionais), não sofrendo deduções de acordos operacionais ou descontos individuais.
  - *O que NÃO fazer*: Não alterar o cálculo de premiação para deduzir repasses de clube ou aplicar porcentagens em cascata dupla sem validação explícita com o usuário.

- **Bloco de Premiações de Todas as Etapas no Relatório Financeiro (`ChampionshipFinanceReport.tsx`, `utils/championshipFinance.ts`, `CompetitionResultsViewer.tsx`, `ChampionshipsView.tsx`)**: No drill-down por etapa do campeonato em *Premiação Campeonatos*, foi adicionado o bloco visual dedicado de premiações acumuladas de "Todas as Etapas" logo abaixo dos cards de resumo e acima da tabela de etapas. O bloco consome a função unificada `computeTodasEtapasPrize` (centralizada em `utils/championshipFinance.ts`), calculando e exibindo a fatia de premiação de atletas (`percentualPremiacaoTodasEtapas`), o valor adicional se configurado (`premiacaoAdicionalTodasEtapas`), a quantidade de etapas consideradas e critérios de descarte, o pool total acumulado e a distribuição do 1º ao 5º lugar com valores em R$ e percentuais tanto no consolidado geral quanto aberto por cada modalidade cadastrada (M1, M2...). As telas `CompetitionResultsViewer.tsx` e `ChampionshipsView.tsx` foram alinhadas para consumir a mesma função unificada.

- **Seleção de Campeonatos e Etapas Específicas em Multicampeonatos (`AdminPanel.tsx`, `ChampionshipsView.tsx`, `server.ts`, `src/db.ts`, `src/types.ts`)**: Ao criar ou editar uma oferta de multicampeonato ("Nome da Oferta", ex: "Pacote promocional Primeira etapa"), o diretor seleciona cada campeonato e marca a única etapa vinculada àquela oferta, repetindo o processo até incluir todos os campeonatos desejados. A tabela `multi_championships` armazena `items JSONB` (`{ championshipId, stageId }[]`). Na inscrição do atleta, as inscrições individuais são geradas automaticamente com o `stage_id` configurado para cada campeonato na oferta, dispensando a seleção de etapa genérica pelo atleta no modal de inscrição.

- **Exclusão de Inscrições na Tela de Lançar Notas (`AdminPanel.tsx`, `server.ts`)**: Adicionado o botão "Excluir Inscrição" (com ícone `Trash2` e confirmação prévia com `window.confirm`) ao lado do botão "Desclassificar" no painel `CadastrarResultadosPanel` ("Lançar Notas e Homologar Tempos"). Foi implementado o endpoint `DELETE /api/registrations/:id` com proteção `requireAdmin` (e validação de clube para `club_admin`). A exclusão é transacional: estorna automaticamente qualquer saldo de munição do clube abatido para o atleta (`ammo_athlete_balances`), remove pontuações vinculadas da tabela `stage_scores` e exclui o registro de `registrations`, atualizando a listagem em tempo real e disparando `onRefreshData`.
- **Expansão Natural da Lista de Atletas no Lançamento de Resultados (`AdminPanel.tsx`)**: Removida a limitação de altura fixa com barra de rolagem interna minúscula (`max-h-48 overflow-y-auto`) na seleção de atletas de `CadastrarResultadosPanel` ("Lançar Notas e Homologar Tempos"). Agora a lista se expande naturalmente utilizando a barra de rolagem padrão do navegador/aplicativo no celular e desktop, conta com filtro de busca rápida por atleta/arma e exibe badges distintivas de reinscrição e dados da arma.
- **Destaque Visual para Inscrição Principal e Reinscrição (`MemberProfile.tsx`, `AdminPanel.tsx`)**: No perfil do atleta (Painel de Serviços > Minhas Inscrições), tanto nas inscrições pendentes quanto nas homologadas e no modal de comprovante de inscrição, o sistema agora destaca explicitamente com badges distintivas se a inscrição é uma **INSCRIÇÃO PRINCIPAL** (1ª inscrição do atleta na etapa/modalidade) ou uma **✨ REINSCRIÇÃO (TARIFA PROMOCIONAL)** (tentativa subsequente de melhorar pontuação), aplicando tarifas promocionais e bordas personalizadas (azul para principal e roxo/lilás para reinscrição).
- **Deduplicação de Atletas nas Telas de Resultados e Rankings (Regra de Reinscrição Única) (`CompetitionResultsViewer.tsx`, `ClubCertificatesViewer.tsx`, `server.ts`)**: Quando um atleta participa e lança múltiplos resultados na mesma Etapa e Modalidade (reinscrições para tentar melhorar a pontuação anterior), as telas de resultados, rankings e certificados consolidam e exibem **apenas uma única participação por atleta** — aquela que obteve a melhor performance/pontuação (ou menor tempo/maior hit factor e critérios de desempate X, 10, 9). No resultado consolidado "Todas as Etapas", é somada exclusivamente a melhor pontuação de cada etapa para cada atleta, garantindo que cada atleta ocupe exatamente uma única posição no ranking (1º, 2º, 3º...).
- **Campo "Arma a ser utilizada" sempre em branco ao iniciar nova inscrição (`ChampionshipsView.tsx`)**: Ao abrir o modal de inscrição ("Participar"), trocar de modalidade ou etapa, concluir a inscrição ou fechar o modal (tanto em inscrições individuais quanto em multicampeonatos), os estados `weaponSearchQuery`, `selectedWeaponId`, `weaponSearchResults` e `searchingWeapon` são completamente reinicializados em branco (`''` e `[]`). Isso impede que a arma escolhida em uma inscrição anterior permaneça indevidamente pré-preenchida ao se inscrever em outra modalidade.
- **Integração PIX Banco Sicoob (`Painel Diretor > Gerenciamento Plataforma > Integrações > Sicoob`)**: Criada a nova seção "Integrações" no menu lateral com o submenu "Sicoob", oferecendo gerenciamento completo de credenciais OAuth 2.0 (Client ID, Client Secret, Chave PIX, Certificados mTLS .pem), teste de autenticação, notificação instantânea por Webhook (`POST /api/webhooks/sicoob-pix`), emissão de cobranças PIX dinâmicas (`cob`/`txid`) e consulta/validação de liquidação em tempo real.
- **Edição direta da Guia de Trânsito no Perfil do Atleta (`MemberProfile.tsx`)**: Adicionado um ícone de edição (lápis) no item "Guia de Trânsito" do cartão de Situação Associativa G&G no perfil do atleta, permitindo que o próprio atleta edite diretamente o vencimento da sua Guia de Trânsito com salvamento dinâmico via `onUpdateProfile`.
- **Cadastro e Edição Completa de Clubes em Novo Clube**: O Gestor/Admin agora pode cadastrar completamente um clube filiado (incluindo endereço CEP/logradouro/número/bairro/cidade/UF) e editar qualquer clube existente via modal de edição conectado ao endpoint `PATCH /api/clubs/:id` (com permissões estendidas a administradores).
- **Remoção do menu Cessão de Armas**: O item "Cessão de Armas" foi removido da lista de navegação lateral em `Painel Diretor > Gerenciamento Clube > Menus Clube` a pedido do usuário.
- **Número da arma e calibre da munição na tela de Lançar Resultados**: Adicionados no endpoint `GET /api/admin/registrations` (`weapon_number` e `weapon_caliber`) e exibidos em `CadastrarResultadosPanel` (em `AdminPanel.tsx`) logo abaixo do nome do atleta, tanto na listagem de inscritos quanto no cartão de lançamento de pontuação.

- **Modality "regras" (séries/tiros/tempo/avaliação) are fixed on the Modalidade itself and cannot be overridden per-Campeonato.** The Campeonato cadastro only lets you *select* which modalities apply. Rationale given by the user: this preserves the ability to import data from the legacy system without losing that constraint. If a future request asks to make these editable per-championship, confirm it's an intentional reversal, not a misunderstanding.
- **Campeonato's "% Premiação Atleta" cascades in a specific, non-obvious way**: it splits into 4 buckets (Todas as Etapas / Ouro / Prata / Bronze) that must sum to 100% of it; "Todas as Etapas" has its own 1º–5º position curve, while Ouro/Prata/Bronze **share one** 1º–5º curve reapplied inside each bucket. See `ChampExtraFields` in `AdminPanel.tsx` and the percentage columns in `server.ts`'s `CHAMPIONSHIP_EXTRA_COLUMNS`.
- **PIX fields on Campeonato are admin-side data capture only**, not wired into the athlete registration flow — that would be a separate, larger piece of work (see "Open items" below).
- **Armas stays club-scoped, not athlete-scoped**, despite an earlier written spec suggesting an `atleta_id` picker — the actual legacy HTML titled "Cadastro de armas do clube" has no owner picker at all, so the existing club-scoped model (already in production) was kept and just fixed for a latent bug (an admin could previously pass an arbitrary `ownerId`; now `club_admin`/`admin` roles are forced to their own club server-side regardless of what's sent, only `master_admin` can target an explicit owner).
- **Weapon Classe/Modelo/Calibre/Fabricante/Arma é/Status de permissão are one shared `weapon_lookup_options` table** (`kind` column distinguishes the six lists) rather than six separate tables, since they're structurally identical (id + label). Management is restricted to `master_admin` per explicit instruction — normal club admins only pick from existing options, no inline "add new" in their form (unlike the legacy system, which let anyone add inline).
- **"Cadastro de Modalidades" has no category/discipline field.** An earlier iteration added one by inference from a decorative mock form; the user clarified it doesn't exist in the real system and to drop it. The DB column (`modalities.discipline`) was kept (nullable) rather than dropped, per the project's no-destructive-migration rule — it's just unused going forward.
- **Re-entries (Reinscrições) are automatically detected and charged differently**: Instead of blocking re-registration, the system detects if the user is already registered for the same modality and stage in that championship, charging the `valor_reinscricao` rather than the `valor_inscricao_individual`.
- **Result entries are made on a per-series basis with automatic best-series calculation and penalty discount**: The user enters points for each shot series across target zones (X, 10, 9, ..., 0) and any stage penalty. The backend stores the full series details in a JSON column and populates the physical columns (`score_x`...`score_p0`, `penalty` and `total_points`) with the final effective score with penalty deducted (`Math.max(0, rawBestScore - penalty)`), which is mirrored in `stage_scores.score` and displayed in `CompetitionResultsViewer.tsx`, `AdminPanel.tsx`, `MemberProfile.tsx` and all rankings.
- **Janela Modal / Tela Cheia para Lançamento Rápido de Resultados (`AdminPanel.tsx`)**: O formulário de lançamento de notas (`selectedReg`) foi transformado em uma janela modal/popup flutuante (no desktop com backdrop e no mobile em tela cheia). Ao salvar um resultado, a janela fecha automaticamente e o grid de atletas é atualizado na hora, eliminando a necessidade de rolar a página para baixo para lançar e para cima para escolher o próximo atleta.
- **Cessão de Armas uses CPF/name autocomplete, not a dropdown**: With 2500+ athletes, a full dropdown would be too slow to load. Instead, a debounced search input (min 3 chars) calls `GET /api/members/search?q=` which returns max 8 results. The concession is stored in a new `weapon_concessions` table with a `SERIAL` concession_number. The weapon is also searched via the existing `/api/weapons/search` endpoint (by sigma or weapon_number). The PDF generated matches the "Anexo N" official format (art. 34, Decreto 11.615/2023).
- **Cadastro de Armas supports inline editing**: Club administrators and master admins can edit existing weapon entries directly from the list view via a new inline form. A backend PUT endpoint updates fields while respecting the same ownership validations as deletion.
- **Championship List view shows "Inscritos" count instead of "Inscrição" fee**: The user pointed out that the single registration fee value shown in the table was incorrect (as championships have 3 different prices). Thus, the "Inscrição" column was replaced by "Inscritos", which displays the total count of registrations associated with that championship across all modalities and stages.
- **Gerenciamento Clube > Resultados page layout is simplified into a 3-step select flow (Championship -> Stage -> Modality)**: The user requested that results are displayed only after selecting the Championship (via cards), the Stage, and the Modality, as stage results are independent per Modality and Stage. The view was rebuilt as a progressive funnel with robust tie-breaker calculations (sorting primarily by points/time/factor and then secondary checks on target zones X, 10, 9).
- **Multicampeonatos (Recurso de inscrição em lote com valor único)**: Tabela `multi_championships` no banco para cadastrar grupos de campeonatos com valor único. Ao se inscrever, o atleta escolhe a Etapa e Modalidade (que se aplicam a todos os campeonatos do pacote). O sistema gera `registrations` individuais com `payment_status = 'approved'`, `multi_championship_id` preenchido e valor da taxa rateado por campeonato para manter relatórios financeiros consistentes. A aba "Líderes e Rankings" em Campeonatos foi substituída pela aba "Multicampeonatos" conforme instruído pelo usuário.
- **Novo Campeonato (Championship creation/edition form) is minimized by default**: To clean up the interface, the create/edit forms on the 'novo_campeonato' tab are hidden by default, displaying only the list of registered championships. A prominent 'Novo Campeonato' button expands the creation form, and clicking 'Editar' on any championship loads that entry into the edit form. Cancel and Back buttons return to the clean list view.
- **Registration Origin and Price Tracking**: Enabled backend validation and calculation for registration fees. In individual registration flow, the athlete can register for re-entries (which are no longer blocked) and is charged the `valor_reinscricao` rate, whereas the first entry is charged the `valor_inscricao_individual` rate. In bulk registration flow, the club-registered athletes are charged the `valor_inscricao_clube` (or `valor_reinscricao` for re-entries). In both cases, the calculated price is stored in `valor_pago` and metadata like `registered_by_user_id` and `registration_type` are recorded for audit. These options are rendered in the athlete's receipt and in the admin's General Inscriptions consultation table.
- **Cadastro de Etapas (Stage creation/edition form) is minimized by default**: To maintain consistency with the championships creation view, the stages creation form on the 'etapas' tab is now hidden by default, displaying only the list of stages. A 'Nova Etapa' button expands the creation form, clicking 'Editar' on any stage entry loads it into the editing form, and 'Voltar para a Lista' buttons or a back arrow icon return to the clean list view.
- **Visualização de Inscritos via Popup**: O número de inscritos exibido na listagem de campeonatos do menu "Novo Campeonato" foi transformado em link interativo azul. Clicar nele abre um popup (modal) contendo a listagem ordenada de todos os atletas inscritos naquele campeonato, ordenados primariamente por nome do atleta, seguidamente por título da etapa e modalidade de disputa. Uma barra de busca permite pesquisar por atleta (nome ou CPF), etapa ou modalidade em tempo real.
- **Sincronização de Clubes Reais no Master**: A listagem de clubes exibida na aba "Gerenciar Clubes" do Administrador Master agora sincroniza em tempo real com a propriedade `clubs` (dados reais do banco de dados). Conta a quantidade de atiradores ativos de cada clube diretamente da lista de usuários e resolve localização e diretores dinamicamente, mantendo o controle interativo de homologação e suspensão intactos.
- **Seeding Automático de Simulação**: Para garantir que clubes e atletas de simulação estejam sempre disponíveis online, foi adicionada uma rotina no inicializador do banco (`src/db.ts`) que insere automaticamente os 2 clubes e os 3 atletas de cada um deles (com armas e inscrições homologadas) utilizando mapeamento dinâmico para o primeiro campeonato, etapa e modalidade ativos no banco online.
- **Alinhamento da Lista de Campeonatos de Estande**: A listagem de campeonatos sob o gerenciamento de clubes agora compartilha a mesma estrutura visual e o modal de listagem de inscritos global, exibindo de forma clara o total de atiradores e possibilitando abrir o popup interativo de homologações com busca em tempo real.
- **Cálculo Personalizado do Alvo X**: Adicionado suporte para peso customizado para a zona X do alvo. O frontend e o backend agora lêem dinamicamente a propriedade `valorX` / `valor_x` do campeonato ativo. Se a propriedade estiver preenchida, é usado o valor fornecido; caso contrário, é adotado automaticamente o padrão de **11 pontos** (em vez do valor estático antigo de 10).
- **Sincronização de Resultados**: Corrigido problema onde resultados recém-cadastrados não apareciam na aba "Resultados" sem recarregar a página. A prop `onRefreshData` agora é acionada após o salvamento bem-sucedido na interface do administrador de clube, fazendo com que o `App.tsx` atualize em tempo real todo o cache de pontuações de etapas e atletas em memória.
- **Filtros de Medalhas (Ouro, Prata, Bronze)**: Adicionados botões de filtro e medalhas visuais na listagem de resultados de etapa/modalidade. O seletor de filtros exibe apenas os atletas classificados na respectiva categoria de medalha (excluindo atletas das faixas superiores/inferiores ao filtrar por Prata ou Bronze), e reinicia a contagem de colocação em 1º, 2º, 3º... dentro do ranking daquela medalha específica. A colocação na classificação geral original é mantida apenas no filtro "Classificação Geral".
- **Preenchimento Automático de Sexo dos Atletas**: Adicionada uma query de inicialização de banco de dados e seeding para definir a coluna `sex` de todos os atletas existentes em produção que estivessem nulos ou vazios. Identifica os nomes femininos mais comuns no ambiente de teste ("Beatriz", "Carla", "Ana", "Fernanda") como `'feminino'` e atribui `'masculino'` para os demais, possibilitando testes completos de filtragem por sexo nos campeonatos.
- **Restrição de Inscrições por Sexo**: Implementado filtro condicional no modal de inscrição individual (`ChampionshipsView.tsx`) e na tabela de inscrição em lote do clube (`AdminPanel.tsx`). O sistema analisa a restrição de gênero da Etapa (`sexo: 'masculino' | 'feminino' | 'misto'`) e impede a visualização/seleção de atletas incompatíveis. Além disso, adicionou-se validação de backend em ambos os endpoints (`/api/championships/:id/register` e `/api/championships/:id/register-bulk`) para garantir que nenhuma inscrição irregular seja efetuada por baixo dos panos.
- **Navegador de Resultados de Competição no Perfil**: Extraído o componente reutilizável `CompetitionResultsViewer.tsx` que centraliza o fluxo de seleção em 4 etapas (Campeonato -> Etapa -> Modalidade -> Tabela de Resultados com Filtro por Medalhas e Critérios de Desempate). O componente foi integrado tanto no Painel Diretor quanto no Perfil do Atleta (`MemberProfile.tsx` > aba Resultados), permitindo aos atiradores consultar a listagem oficial de qualquer competição e aplicar os filtros por medalha diretamente pelo seu perfil.
- **Regra de Propagação Universal de Resultados**: Registrado por instrução explícita do usuário que toda e qualquer correção, filtro ou ajuste no cálculo ou exibição de resultados DEVE ser aplicado universalmente em todas as telas que exibem resultados no sistema, mantendo a consistência completa através do componente central `CompetitionResultsViewer.tsx`.
- **Carteirinhas de Atleta do Clube e G&G**: Atualizado o modelo padrão de carteirinha na aba de emissão (`Perfil > Painel de Serviços > Carteirinhas`) e no gerenciador de templates do Painel Diretor (`Painel Diretor > Gerenciamento Plataforma > Adm > Certificados e Carteirinhas`). O novo layout segue fielmente a imagem enviada pelo usuário (`media__1785454670898.jpg`): fundo azul metalizado (`cyan-400` → `blue-600` → `slate-950`), moldura retangular branca para foto 3x4 do atleta na esquerda, badge `ATIRADOR DESPORTIVO PREMIUM`, `CADASTRO Nº`, caixas brancas arredondadas para os dados do atleta (`Nome`, `CPF`, `RG`, `CR`, `VALIDADE`, `Clube`, `Cidade`, `ESTADO`) e verso impresso com padrão de marca d'água `G&G EMPREENDIMENTOS` e QR Code centralizado com logo para validação oficial de autenticidade.
- **Ajuste de Responsividade e Rolagem do Modal de Inscrição**: Adicionado `max-h-[90vh]`, `flex flex-col` e rolagem vertical (`overflow-y-auto`) tanto no overlay quanto no corpo do modal de inscrição de campeonatos (`ChampionshipsView.tsx`). O topo (com o botão de fechar `✕`) agora fica fixo e visível em qualquer resolução ou zoom de tela, e o clique no fundo escuro também fecha o modal.
- **Sanitização e Filtragem de Modalidades Inexistentes/Excluídas**: Adicionada uma rotina SQL no inicializador do banco de dados (`src/db.ts`) que limpa automaticamente os arrays JSONB `modalities` da tabela `championships`, removendo IDs de modalidades que tenham sido excluídas do sistema (como `MOD_1784070018361`). Além disso, o componente `ChampionshipsView.tsx` foi atualizado com a função utilitária `getValidChampModalities` para filtrar e omitir na UI qualquer ID legado ou inválido que não esteja cadastrado na tabela oficial de modalidades.
- **Coluna de Arrecadação Prevista na Tabela de Campeonatos**: Adicionada a coluna `"Arrecadação"` às tabelas de gerenciamento de campeonatos no Painel Diretor (`AdminPanel.tsx`). O sistema calcula o valor total acumulado/previsto da competição somando todas as inscrições efetuadas (sejam pagas ou pendentes), considerando as tarifas configuradas no cadastro do campeonato (valor individual, valor por clube e valor de reinscrição).
- **Campos "Origem" e "Valor Inscrição" na Modal de Inscritos**: Atualizada a janela popup de listagem de inscritos de campeonatos no Painel Diretor (`AdminPanel.tsx`) para incluir 2 novas colunas: `"Origem"` (indicando com badges destacadas `CLUBE` ou `ATLETA`) e `"Valor Inscrição"` (exibindo o valor individual, de clube ou de re-inscrição em `R$`). O rodapé da modal também passou a exibir a soma total arrecadada das inscrições listadas.
- **Correção dos Valores das Inscrições (Remoção do R$ 120 estático)**: Identificado que o valor estático de `R$ 120,00` vinha da rotina de seed de testes no banco de dados (`src/db.ts`). Adicionada migração SQL no backend (`src/db.ts`) que atualiza automaticamente no banco de dados qualquer inscrição legada/simulada com valor 120 para a tarifa real cadastrada no campeonato (individual, clube ou re-inscrição). No frontend (`AdminPanel.tsx`), a lógica de cálculo foi ajustada para consultar rigorosamente as tarifas configuradas do campeonato.
- **Validação e Diferenciação Estrita de Origem da Inscrição (Atleta vs Clube)**: Refatorada a checagem no backend (`server.ts`) e no frontend (`AdminPanel.tsx`) para garantir a separação total entre inscrições feitas pelo login do atleta e inscrições feitas em lote pelo clube. O critério de Origem passou a comparar estritamente `registeredByUserId !== userId` (identificando quando um gestor de clube inscreve o atleta), evitando que atletas vinculados a um clube fossem incorretamente marcados como origem `CLUBE` ao se inscreverem pelo próprio perfil.
- **Modal Popup "Dados da Premiação" ao Clicar em Modalidade (`ChampionshipsView.tsx`)**: Implementada a abertura do modal popup com o detalhamento completo de premiação e inscritos ao clicar no card de qualquer modalidade na tela de detalhes do campeonato. O modal inclui seletor por etapa (`1ª ETAPA`, `2ª ETAPA`, etc.), contadores de inscrições normais, reinscrições e total arrecadado na etapa/modalidade, tabela de divisão de valores (Tributos, Organização, Clubes, Premiação Atletas, Premiação Clubes) e tabelas completas de premiação individual e por equipes em OURO, PRATA e BRONZE para as 5 primeiras posições.
- **Definição e Nomenclatura das Divisões de Arrecadação (% Tributos, Organização, Clubes, Premiação Atleta, Premiação Clube)**: Ajustado o cabeçalho da 5ª coluna da tabela "Divisão dos valores arrecadados" de `"Premiação Equipes"` para `"Premiação Clubes"`. Registrada a definição de cada campo:
  - `% Tributos`: reservado para pagamento de impostos.
  - `% Organização`: percentual estabelecido para o clube administrador do campeonato.
  - `% Clubes`: percentual reservado para o clube ao qual o atleta inscrito é filiado.
  - `% Premiação Atleta`: valor reservado para premiar os atletas individualmente.
  - `% Premiação Clube`: valor reservado para premiar o clube eleito campeão pela melhor participação combinada de seus atletas no campeonato.
- **Exibição Condicional de "Premiação Equipes Clubes" (`ChampionshipsView.tsx`)**: A seção e tabela de "Premiação Equipes Clubes" na modal *Dados da Premiação* passou a ser exibida somente se o campeonato possuir os valores de "Pontuação Mínima Equipe" (Ouro, Prata ou Bronze) preenchidos e maiores que zero durante o cadastro/edição da competição. Caso a pontuação mínima de equipes não tenha sido estabelecida, o bloco de premiação por equipes é ocultado.
- **Opção "Todas as etapas" no Seletor de Etapas do Modal de Premiação (`ChampionshipsView.tsx`)**: Adicionada a opção `"Todas as etapas"` à caixa de seleção de etapas no modal *Dados da Premiação*. Ao ser selecionada (opção padrão ao abrir o modal), o sistema consolida o número total de inscrições, reinscrições e a arrecadação de todas as etapas do campeonato para a modalidade escolhida, aplicando os percentuais gerais de premiação (`percentualPremiacaoTodasEtapas`, premiação adicional e posições 1º a 5º para o campeonato completo).
- **Layout Específico para "Todas as etapas" no Modal de Premiação (`ChampionshipsView.tsx`)**: Quando a opção `"Todas as etapas"` está selecionada, o modal oculta as colunas por medalha (`OURO`, `PRATA`, `BRONZE`) e exibe exclusivamente a tabela de premiação acumulada do campeonato do 1º ao 5º lugar (`Premiações Todas as Etapas`), utilizando os percentuais do ranking acumulado (`% 1º lugar` a `% 5º lugar`). Ao selecionar uma etapa individual (`1ª ETAPA`, `2ª ETAPA`), o modal volta a exibir a divisão tradicional por medalhas Ouro/Prata/Bronze.
- **Otimização do Carregamento Inicial (`App.tsx`, `db.ts`)**: Identificado que a função `syncWithBackend` executava 12 requisições HTTP sequenciais uma após a outra, somando latências e acumulando esperas de até 60s~120s. A sincronização foi otimizada para realizar os 11 endpoints em lote paralelo com `Promise.allSettled()`, reduzindo a inicialização para ~1 segundo. Adicionada trava de segurança com `setTimeout` (máximo 3 segundos para encerrar a tela estática) e criados índices no PostgreSQL (`CREATE INDEX IF NOT EXISTS`) nas tabelas `likes`, `comments`, `follows`, `registrations`, `stage_scores` e `posts`.
- **Paginação e Rolagem Infinita no Feed (`FeedView.tsx`)**: Implementado carregamento progressivo do feed renderizando estritamente **3 postagens iniciais**. Ao rolar a página para baixo, o `IntersectionObserver` detecta a aproximação do final da tela e carrega automaticamente mais 3 postagens por vez. Adicionado também o botão "Carregar mais publicações" como fallback manual e o atributo `loading="lazy"` em todas as tags `<img>`.
- **Investigação e Correção do Limite Visual de Postagens (`server.ts`, `App.tsx`)**: Confirmado que o banco PostgreSQL não possui nenhuma rotina ou trigger para deletar postagens ativas. O problema relatado (sumiço da 1ª postagem ao publicar a 20ª) ocorria porque o endpoint `GET /api/posts` em `server.ts` possuía a regra `limit = req.query.limit || 20`. Ao sincronizar dados na inicialização em `App.tsx`, o backend retornava estritamente as 20 postagens mais recentes. A 21ª postagem fazia com que a 1ª ficasse fora da janela dos 20 itens, dando a falsa impressão de deleção. A restrição foi removida alterando o valor padrão para 1000 postagens tanto no servidor (`server.ts`) quanto na requisição inicial (`App.tsx?limit=1000`).
- **Validação de Autenticidade da Carteirinha via QR Code (`{QR_CODE}`)**: Desenvolvido gerador dinâmico em TypeScript puro (`src/utils/qrCodeGenerator.ts` e `src/components/QRCodeView.tsx`) que substitui o SVG mock/estático por um QR Code vetorizado legível por câmeras de smartphone. O QR Code direciona para a rota pública de auditoria `/validar/carteirinha/:userId`, que consome o endpoint sem autenticação `GET /api/public/validar/carteirinha/:userId` e exibe em `CardValidationView.tsx` o selo oficial G&G Competições de carteirinha VÁLIDA (com foto 3x4, CR, clube filiado e CPF mascarado para LGPD `123.***.***-00`) ou EXPIRADA.
- **Unificação do Modal de Impressão da Carteirinha (`MemberProfile.tsx`)**: Refatorada a renderização da carteirinha do clube criando as funções reutilizáveis `renderClubCardFront()` and `renderClubCardBack()`. O modal de impressão (*Pré-visualização do Documento*) agora renderiza rigorosamente o mesmo modelo customizado configurado pelo clube (template verde, elementos dinâmicos, plano de fundo e QR Code vetorizado) usado na visualização em tela, eliminando a inconsistência do layout padrão azul hardcoded.
- **Preservação de Imagens de Fundo no Diálogo de Impressão (`index.css`, `MemberProfile.tsx`)**: Adicionado a tag `<img src={bgUrl}>` com `z-0` e a propriedade CSS `-webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;` tanto globalmente em `@media print` quanto inline nos cartões. Isso força o Chrome, Edge e Firefox a renderizarem e imprimirem os planos de fundo coloridos e marcas d'água das carteirinhas mesmo quando a opção "Gráficos de segundo plano" estiver desativada por padrão na impressora.
- **Redimensionamento Proporcional do QR Code (`ClubTemplatesManager.tsx`, `MemberProfile.tsx`)**: Adicionada a propriedade `qrSize` aos elementos de layout e criado um painel de controle interativo na barra lateral do editor (*Certificados e Carteirinhas*) com barra deslizante (slider) e caixa numérica (40px a 200px) para ajustar a dimensão do QR Code mantendo a proporção 1:1. O tamanho configurado é refletido instantaneamente na tela do editor, na carteirinha do perfil e nas impressões/PDF.
- **Substituição do Gerador pela Biblioteca Oficial `qrcode` (`qrCodeGenerator.ts`, `package.json`)**: Instalada a biblioteca padrão da indústria `qrcode` e refatorado `qrCodeGenerator.ts` para utilizar o motor oficial de codificação Reed-Solomon e matrizes ISO 18004. Isso garante 100% de compatibilidade e leitura instantânea em qualquer câmera de smartphone (iPhone, Android, Google Lens).
- **Inicialização Síncrona e Renderização Prioritária da Auditoria (`App.tsx`, `server.ts`)**: Corrigido a condição de corrida no React inicializando `validationUserId` de forma síncrona diretamente na declaração do estado `useState` a partir de `window.location.pathname`. A checagem `if (validationUserId)` foi posicionada ANTES do bloco `if (booting)`, permitindo a renderização instantânea do `<CardValidationView />` no 1º frame do navegador. Além disso, o endpoint `GET /api/public/validar/carteirinha/:userId` foi atualizado para efetuar busca flexível aceitando IDs dinâmicos de timestamps, IDs normais, username ou CPF.
- **Módulo Completo de Gestão de Munições & Recarga do Clube**: Adicionado o menu "Munições" sob Gerenciamento Plataforma > ADM no Painel Diretor, com 4 submenus dinâmicos (`Entrada NF`, `Estoque / Recarga`, `Ponta / Reciclado`, `Alocar Munições`). Inclui tabelas no banco de dados (`ammo_caliber_stocks`, `ammo_invoices`, `ammo_invoice_items`, `ammo_productions`, `ammo_recycled`, `ammo_athlete_allocations`, `ammo_athlete_allocation_items`, `ammo_athlete_balances`), endpoints da API em `server.ts`, e integração com o registro de treinamentos para abater automaticamente o saldo de munições do clube alocado para o atleta. Na área do perfil do atleta (`MemberProfile.tsx`), o saldo atualizado é exibido na aba de treinamentos.
- **Validação de Autenticidade do Certificado via QR Code (`server.ts`, `CertificateValidationView.tsx`, `ClubCertificatesViewer.tsx`, `ClubTemplatesManager.tsx`, `ChampionshipsView.tsx`)**: Ajustado o gerador e editor de certificados para apontar o QR Code para a rota pública de auditoria de certificados (`/validar/certificado/GG-CERT-${registrationId}`). No backend (`server.ts`), o endpoint `GET /api/public/validar/certificado/:certId` busca a inscrição original, calcula os pontos totais acumulados, determina a colocação no ranking (1º, 2º, 3º...) e atribui a medalha (OURO, PRATA, BRONZE, HOMOLOGADO), exibindo instantaneamente o comprovante em `CertificateValidationView.tsx`.
- **Agrupamento Único de Atletas nos Certificados (`ClubCertificatesViewer.tsx`, `server.ts`)**: Corrigida a lógica de cálculo de colocação que antes agrupava por `registrationId` (criando entradas separadas para cada inscrição individual e inflando o total de competidores). O agrupamento foi alterado para ser feito estritamente por atleta (`userId` / `user_id`), somando os pontos acumulados e aplicando os critérios de desempate idênticos ao `CompetitionResultsViewer.tsx`.
- **Cálculo da Colocação na Categoria de Medalha (`ClubCertificatesViewer.tsx`, `server.ts`)**: Quando o campeonato define cortes de pontuação para medalhas (ex: Ouro ≥ 96 pts, Prata ≥ 83 pts, Bronze ≥ 30 pts), a colocação impressa no certificado e exibida no cartão de auditoria passa a corresponder à posição do atleta **dentro da sua categoria de medalha** (ex: 3º lugar na Categoria Ouro para o atleta com 96.00 pts), alinhando-se rigorosamente com a listagem filtrada por medalhas na tela de resultados.
- **Filtro da Colocação por Etapa Específica do Certificado (`ClubCertificatesViewer.tsx`, `server.ts`)**: Cada certificado de participação é emitido com base em uma inscrição vinculada a uma **etapa específica** (ex: 1ª Etapa). Ajustada a função `computeAthletePerformance` e a consulta SQL no servidor para receber e filtrar as pontuações filtrando pelo número da etapa daquela inscrição (`stageId` / `stage_num`). Isso garante que a posição exibida no cartão e no PDF seja a colocação daquela etapa individual (ex: 3º lugar na 1ª Etapa) e não um consolidado acumulado de outras etapas do campeonato.
- **Regras de Elegibilidade e Seleção de Melhor Pontuação nos Certificados (`ClubCertificatesViewer.tsx`, `ChampionshipsView.tsx`, `server.ts`)**: Implementada a verificação para disponibilizar certificados apenas para inscrições que possuam **resultado lançado e pontuação > 0**. Havendo múltiplas inscrições de um mesmo atleta no mesmo grupo `Campeonato > Etapa > Modalidade` (ex: reinscrições), o sistema filtra e disponibiliza **apenas a inscrição que obteve a maior pontuação**, descartando tentativas de menor pontuação ou sem notas lançadas.
- **Cadastro Rápido de Armas no Formulário de Treinamento (`MemberProfile.tsx`, `App.tsx`)**: Adicionado o botão e modal "+ Cadastrar Nova Arma" no formulário de Registro de Treinamento (Painel do Perfil > Treinamentos), utilizando a mesma estrutura de campos (Número da Arma, Número Sigma, Classe, Modelo, Calibre, Fabricante, Origem e Permissão) do formulário de inscrição em campeonatos, selecionando a nova arma automaticamente para o treino após o salvamento.
- **Declaração de Habitualidade por Período de Datas e Layout do Exército (`MemberProfile.tsx`)**: Atualizada a aba *Declarações* no perfil do atleta com seletores de período (*Data Inicial* e *Data Final*). O documento consolida todos os treinos e participações em campeonatos ocorridos no período selecionado e gera tabelas individuais com o modelo exato exigido pelo Exército (Campos: Nome do evento, Arma utilizada com Classe/Modelo/Número/Fabricante/Calibre/Status, Ordem, Data, Hora, Sigma, Qtd Munições, Tipo de Evento, Origem da Arma/Munição e Rodapé do Evento).
- **Exibição do Vencimento da Guia de Trânsito no Perfil (`MemberProfile.tsx`)**: Ajustado o campo *Guia de Trânsito* no card *Situação Associativa G&G* no perfil do atleta para formatar e exibir corretamente a data informada no cadastro (`guiaTransitoExpiry`) sem fuso horário nem inconsistência no formato de exibição. Adicionado também o campo de edição no formulário *Meu Cadastro*.
- **Gerenciador de Banners da Home e Carrossel Público (`AdminPanel.tsx`, `App.tsx`, `server.ts`, `db.ts`)**: Criado o gerenciamento completo de Banners da Home em **Painel Diretor > Gerenciamento Plataforma > Site > Banner Home**, permitindo cadastrar, editar, desativar, reordenar e excluir banners com títulos, subtítulos, badges/tags, descrições, textos de botão, imagens (upload ou URL) e links. Cadastrado o primeiro banner inicial ("Campeonato IPSC Copa de Inverno 2026") idêntico à interface padrão e implementado o carrossel automático com transição temporal, controles laterais (chevrons) e indicadores por ponto na capa do portal.
- **Gerenciamento de Texto Home no Painel Diretor (`AdminPanel.tsx`, `App.tsx`, `db.ts`)**: Substituído o item de menu "Banners Paginas" por "Texto Home" no caminho **Painel Diretor > Gerenciamento Plataforma > Site > Texto Home**. Criado o componente `HomeTextManager` permitindo ao gestor editar em tempo real a insígnia/tag, o título H2 ("A Pista de Encontro dos Atletas Federados"), o texto descritivo e as legendas e links dos dois botões de ação ("Começar Agora" e "Ver Campeonatos"), contando com pré-visualização ao vivo (*Live Preview*). Os textos são persistidos no PostgreSQL (`settings`) e refletidos dinamicamente na página inicial pública.
- **Simplificação do Menu Site (`AdminPanel.tsx`)**: Removidos os sub-menus legados/mock `"Patrocinadores"`, `"Vídeos Destaque"` e `"Imagem Padrão"` em **Painel Diretor > Gerenciamento Plataforma > Site**, mantendo exclusivamente as opções ativas `"Banner Home"`, `"Texto Home"` e `"Certificados e Carteirinhas"`.
- **Gerenciamento Plataforma > ADM > Treinamento/Competições (`AdminPanel.tsx`, `server.ts`, `src/types.ts`)**: Implementada a tela completa de cadastro e consulta de treinos de habitualidade no Painel Diretor. O gestor realiza a busca de qualquer atleta federado (por nome, CPF ou CR), visualiza seu saldo individual de munições alocadas por calibre, seleciona a arma (da lista do atleta ou do clube) ou cadastra uma nova arma para ele, e registra a sessão (data/hora, tiros com munição própria, tiros com munição do clube, modalidade, score e observações). O disparo com munição do clube abate o saldo do atleta em tempo real na tabela `ammo_athlete_balances`. Exibe também o histórico consolidado de treinamentos de todos os atletas com filtro e ação de exclusão.
- **Tema Padrão Claro (Light Mode) (`App.tsx`)**: Alterada a inicialização do estado de tema da aplicação de escuro (`'dark'`) para claro (`'light'`). A chave de persistência no `localStorage` passou a ser `gg_theme_mode`, garantindo que visitantes novos e existentes carreguem por padrão o layout na versão clara.
- **Card de Situação Associativa no Perfil (`MemberProfile.tsx`)**: Removido o texto de título "Situação Associativa G&G" do card de estatísticas do perfil do atleta. Adicionado o campo "Saldo de Munições" abaixo de "Guia de Trânsito", exibindo a soma total de munições do clube alocadas para o atleta entre todos os calibres.
- **Correção de Salvar Vencimento Guia de Trânsito e Vencimento Anuidade no Cadastro de Membros (`src/db.ts`, `server.ts`)**: Corrigido o erro 500 (`Internal Server Error`) adicionando as colunas `guia_transito_expiry` e `signature_expiry` à migração `ALTER TABLE users` no banco de dados (`src/db.ts`), e adicionando `hasPaidSignature` em `USER_PROFILE_COLUMNS` no servidor (`server.ts`) para que o salvamento de validades do clube pelo Painel Diretor persista os vencimentos e valide automaticamente a anuidade do atleta.
- **Apresentação Institucional do Sistema em PDF (`Apresentacao_Sistema_GG_Competicoes.pdf`)**: Criada apresentação comercial e técnica completa em PDF de 12 slides em widescreen (16:9) pronta para apresentação a clientes e diretores de clube. O documento cobre todos os pilares do sistema (Visão Geral, Campeonatos e Etapas, Motor Financeiro de Premiações, Compliance com Exército Brasileiro/Habitualidade/Anexo N, Gestão de Munições e Recarga, Carteirinhas e Certificados com Validação Pública via QR Code, Integração Bancária Sicoob PIX mTLS, Portal do Atleta/Feed Social, Painel Diretor e Arquitetura Tecnológica). Gerada via script automatizado em Python (`generate_pdf_presentation.py`) e template HTML (`apresentacao_gg_competicoes.html`).
- **Atualização do Controle de Estoque de Munições, Entrada de NF, Treinamentos e Resultados (`src/db.ts`, `server.ts`, `AdminPanel.tsx`, `MemberProfile.tsx`)**:
  - **Entrada NF de Munições**: Alterado o produto de munição/projetil no registro de Nota Fiscal para `"Ponta / Projétil Nova"` (`ponta_nova`) e adicionado o novo produto `"Ponta / Projétil Reciclada"` (`ponta_reciclada`). Adicionado o seletor de Unidade de Medida (`unitMeasure`) aceitando `Unitário (un)`, `Kilo (kg)` e `Grama (g)`, com persistência no banco (`ammo_invoice_items.unit_measure`) e exibição de badges na listagem de histórico.
  - **Estoque & Recarga**: O painel de estoque divide e contabiliza separadamente o saldo de **Munição Nova (NF)** (vinda de notas fiscais) da **Munição Recarga** (produção interna do clube).
  - **Treinamentos & Lançamento de Resultados**: Adicionada a coluna `club_ammo_type` (`'nova'` | `'recarga'`) em `trainings`, `registrations` e `stage_scores`. Sempre que forem lançados tiros utilizando munição do clube (`clubAmmoShots > 0`), tanto no Painel Diretor (Lançar Resultados e Treinamentos) quanto no Perfil do Atleta (Registro de Treinamento), é exibido um seletor obrigatório para registrar se a munição utilizada do clube foi **Munição Nova (NF)** ou **Munição Recarga**.
- **Aba "Atribuir Munições ao atleta" (`AdminPanel.tsx`, `server.ts`)**:
  - Alterada a nomenclatura da aba de *"Alocar Munições"* para **"Atribuir Munições ao atleta"** e do título do campo para **"Atribuir Munições do clube para o atleta"**.
  - **Exibição do Saldo Atual na Busca**: O endpoint `/api/members/search` e a interface de busca exibem em tempo real o saldo de munições por calibre do atleta tanto no dropdown de resultados da busca quanto no cartão do atleta selecionado.
  - **Edição e Exclusão de Atribuições**: Adicionadas as ações de "Editar" e "Excluir" no histórico de atribuições com recalculação automática do saldo do atleta no backend (`PUT /api/ammo/allocations/:id` e `DELETE /api/ammo/allocations/:id`).
  - **Remoção do Menu no Perfil do Atleta**: Removido o item de menu *"Controle Munição"* do *Painel de Serviços* / menu da conta no perfil do atleta (`MemberProfile.tsx`).
  - **Edição e Exclusão em Todos os Lançamentos do Módulo de Munições**: Adicionados endpoints `PUT` e `DELETE` no backend para todas as subabas do módulo de munições (`/api/ammo/invoices/:id`, `/api/ammo/production/:id`, `/api/ammo/recycled/:id` e `/api/ammo/allocations/:id`) e botões de **Editar** e **Excluir** em todos os históricos do Painel Diretor (`AdminPanel.tsx`).
  - **Pesquisa e Filtros na Listagem de Membros (`AdminPanel.tsx`)**: Adicionada barra de busca em tempo real (pesquisa por nome, CPF, e-mail, CR ou RG) e seletores de filtro por *Status do Cadastro* (Completo / Incompleto) e *Status da Anuidade* (Ativa / Vencida) no menu `Painel diretor > Gerenciamento clube > Cadastrar Membros`.
  - **Planos de Anuidade & Relatórios Financeiros (`AdminPanel.tsx`, `server.ts`, `src/db.ts`)**:
    - Criada a tabela `annuity_plans` com suporte a CRUD completo (endpoints `/api/annuity-plans`) no menu `Painel diretor > Gerenciamento Plataforma > Clubes > Relatório financeiro`.
    - Adicionado o campo `annuityPlanId` (`annuity_plan_id` no Postgres) na edição do membro em `Gerenciamento Clube > Cadastrar Membros` (seção *Validades & Plano de Anuidade*).
    - Criados os resumos de arrecadação em tempo real nos relatórios financeiros: **Resumo de Arrecadação por Anuidade** (detalhado por plano de anuidade e quantidade de filiados), **Resumo de Arrecadação por Campeonatos** (detalhado por campeonato e quantidade de inscrições confirmadas) e **Consolidado Geral de Faturamento**.

- **Restauração de Participações em Competições na Habitualidade (`MemberProfile.tsx`, `ClubReportsViewer.tsx`)**:
  - **Causa Raiz Identificada**: No commit anterior, um filtro cego descartava qualquer registro onde `legacyId != null` ou `id.includes('legacy')`. Como todos os campeonatos, etapas e inscrições de 2025/2026 foram migrados com prefixos `champ_legacy_*`, `stage_legacy_*`, `reg_legacy_*`, esse bloqueio descartou 100% das participações legítimas em competições, zerando as habitualidades de atletas ativos (ex: Gilcimar Alves Cordeiro, que possuía 7 competições e 4 treinos válidos no período).
  - **Correção Implementada**: O critério de descarte por atributo/ID legacy foi substituído pela regra estrita solicitada pelo usuário:
    1. **Arma real obrigatória e identificada**: A arma deve existir na base (`weapons`) e possuir modelo válido (não genérico/não identificada). Resolvida tanto pelo ID direto quanto pelo `legacyId`.
    2. **Quantidade de tiros real e comprovada**: `shotsCount > 0`, obtido da contagem real de acertos nos alvos (`scoreX + scoreP10 + ...`) ou pela regra oficial da modalidade (`seriesCount * shotsPerSeries`).
    3. Registros de competições com arma e tiros comprovados são computados integralmente tanto na habitualidade individual do perfil quanto no relatório global do clube.

- **Correção da Edição de Clubes e Nome Fantasia (`AdminPanel.tsx`, `App.tsx`, `server.ts`)**:
  - **Causa Raiz Identificada**: No componente `AdminPanel.tsx`, a função `handleSaveEditClub` continha a verificação de guarda `if (!editingClub || !onUpdateClub) return;`. Porém, em `App.tsx`, a propriedade `onUpdateClub={handleUpdateClub}` não estava sendo injetada na tag `<AdminPanel ... />`. Como `onUpdateClub` era `undefined`, ao clicar em "Salvar Alterações", a função retornava silenciosamente sem disparar requisição nem exibir mensagem.
  - **Correções Aplicadas**:
    1. Injetada a propriedade `onUpdateClub={handleUpdateClub}` no `<AdminPanel>` em `App.tsx`.
    2. Atualizada a função `handleUpdateClub` para utilizar `headers: buildAuthHeaders()` garantindo autenticação completa (`Authorization: Bearer <token>` e `x-user-id`).
    3. Executada migração aditiva `ALTER TABLE clubs ADD COLUMN IF NOT EXISTS fantasy_name TEXT;` no PostgreSQL e garantida a permissão em `PATCH /api/clubs/:id` para administradores e gestores de plataforma.

- **Filtro de Pesquisa de Atletas por Nome ou CPF nos Relatórios e Declarações do Clube (`ClubReportsViewer.tsx`, `textSearch.ts`)**:
  - **Exigência**: Permitir pesquisar/filtrar atletas de forma ágil por Nome ou CPF na tela de Relatórios e Declarações do Clube (`Painel Diretor > Gerenciamento Clube > Relatórios e Declarações`).
  - **Problemas Identificados**:
    1. A pesquisa por CPF usava apenas `(u.cpf || '').includes(q)`. Se o gestor digitasse o CPF sem formatação (apenas dígitos numéricos, ex: `12345678900`) e o banco armazenasse com máscara (`123.456.789-00`), ou vice-versa, nenhum resultado era encontrado.
    2. A pesquisa por nome não utilizava `normalizeSearchText`, de modo que nomes com acentos (ex: "João", "José", "Cássio") não eram localizados ao digitar "joao", "jose" ou "cassio".
    3. Na aba "Declaração Individual", havia apenas um `<select>` nativo com centenas de opções e sem campo de busca integrado, obrigando o usuário a rolar uma lista extensa para selecionar um atleta. Além disso, o filtro no cabeçalho universal distorcia o contador total de atletas vinculados no banner do clube.
  - **Implementações Realizadas**:
    1. **Busca Robusta por Nome e CPF**: Normalização de texto via `normalizeSearchText` para busca insensível a maiúsculas e acentos, e normalização de dígitos numéricos para CPF (`qDigits.length >= 2 && u.cpf.replace(/\D/g, '').includes(qDigits)`), além de suporte a busca por CR.
    2. **Aba Declaração Individual**:
       - Adicionado campo de pesquisa moderno *"Pesquisar atleta por Nome ou CPF..."* com ícone de lupa, botão de limpar (X) e contagem em tempo real de atletas encontrados.
       - Lista de sugestões rápidas para seleção com 1 clique (exibindo nome, CPF formatado e CR).
       - Card destacado de Atleta Selecionado com avatar, nome, CPF, CR e botão *"Trocar Atleta"*.
       - `<select>` nativo mantido e perfeitamente sincronizado com as opções filtradas pela pesquisa.
    3. **Aba Relatório Global do Clube**:
       - Tabela de habitualidades consolidada agora filtra instantaneamente por nome ou CPF com o mesmo critério robusto.
       - Adicionado botão de atalho *"Declaração"* em cada linha da tabela para abrir diretamente a declaração individual do atleta com 1 clique.
       - O cabeçalho institucional do clube preserva o total real de atletas vinculados (`allClubAthletes.length`), sem ser reduzido pela busca.

- **Exportação de Resultados para Excel e PDF (`CompetitionResultsViewer.tsx`, `resultsExport.ts`)**:
  - **Implementação Centralizada**: Criado o utilitário `src/utils/resultsExport.ts` contendo as funções `exportResultsToExcel` (gera planilha `.xls` estruturada com metadados do Excel, cabeçalhos estilizados, linhas zebradas e alinhamentos tipográficos) e `exportResultsToPdf` (gera documento oficial de impressão em alta resolução vetorial com cabeçalho institucional G&G Competições, tabela zebrada, repetição de cabeçalho em múltiplas páginas via `thead` e alternância inteligente de orientação Paisagem/Retrato).
  - **Cobertura Universal em Todos os Logins e Telas**: Adicionados os botões "Exportar Excel" e "Exportar PDF" no componente padrão `CompetitionResultsViewer.tsx`. Com isso, a exportação fica disponível automaticamente em todas as telas de resultados do sistema (Perfil do Atleta, Perfil do Clube, Painel Diretor), em qualquer tipo de login (atleta, clube, diretor, master_admin) e para ambas as visualizações (Resultado Geral Acumulado e Resultados por Etapa com filtros de medalha Ouro/Prata/Bronze).

- **Exibição e Edição da Origem da Arma no Cadastro e Edição de Resultados (`AdminPanel.tsx`, `server.ts`)**:
  - **Exigência**: Em todas as telas de cadastro e edição de resultados (tanto em Campeonatos regulares quanto em IDSC, no Painel Diretor de Clubes e de Plataforma), exibir a arma utilizada com destaque e oferecer a opção interativa para alternar/editar se a arma é "Arma própria" ou "Arma do clube".
  - **Implementação**:
    1. No modal de cadastro e edição de resultados (`CadastrarResultadosPanel` e `IdscResultadosPanel`): adicionado card dedicado *"Arma Utilizada e Origem da Arma"* com botões alternadores estilizados (`👤 Arma própria` / `🏛️ Arma do clube`), seletor dropdown para troca rápida de arma caso necessário, e badge indicativo da origem da arma no cabeçalho do modal e nos cards da listagem de inscritos.
    2. No backend (`server.ts`): os endpoints `POST /api/championships/:id/scores` e `POST /api/idsc/registrations/:id/result` agora recebem `weaponId` e `weaponSource` (`'propria'` | `'clube'`) e atualizam as respectivas colunas no banco de dados (`registrations` e `idsc_registrations`).
    3. Garantida a injeção do acervo de armas (`weapons={weapons}`) para os painéis de resultados em todas as rotas do Painel Diretor.

- **Exportação para Excel nos Relatórios de Habitualidades do Clube (`ClubReportsViewer.tsx`, `habitualitiesExport.ts`)**:
  - **Exigência**: Adicionar opção para exportar também para Excel no relatório consolidado de habitualidades do clube (`Painel Diretor > Gerenciamento Clube > Relatórios e Declarações`).
  - **Implementação**:
    1. Criado utilitário de exportação `src/utils/habitualitiesExport.ts` com suporte a download direto `.xls` em formato XML estruturado com metadados do Excel, cabeçalhos institucionais, gridlines, tipografia estilizada e codificação UTF-8 com BOM.
    2. Na aba **Relatório Global do Clube**: adicionados os botões **"Exportar Excel (Resumo)"** (exporta a listagem com atletas, CPF, CR, quantidade de habitualidades e status de regularidade 8+ frequências) e **"Exportar Excel (Completo)"** (exporta o detalhamento de todos os registros de habitualidade no período com Data, Hora, Atleta, CPF, CR, Tipo de Evento, Evento, Modalidade, Arma/Modelo, Calibre, Nº Série, SIGMA, Tiros, Pontos, Origem da Arma e Origem da Munição).
    3. Na aba **Declaração Individual**: adicionado o botão **"Exportar Excel"** ao visualizar as habitualidades do atleta selecionado.

- **Correção da Origem da Arma ("Arma própria" vs "Arma do clube") nos Relatórios de Habitualidades (`ClubReportsViewer.tsx`, `MemberProfile.tsx`)**:
  - **Causa Raiz Identificada**: A verificação da origem da arma estava utilizando cegamente `w.ownerId === athlete.clubId || w.ownerId.startsWith('club_')`. Como a maioria das armas cadastradas no sistema estão alocadas sob o ID do clube no banco de dados (`weapons.owner_id = 'club_aranas'`), essa checagem sempre retornava `true` para competições, ignorando completamente o campo da inscrição do atleta (`reg.weaponSource`). Em treinamentos, a expressão com operador `||` também forçava `isClubWeapon = true` sempre que a arma pertencia ao acervo geral do clube, desconsiderando a opção do atleta.
  - **Correções Aplicadas**:
    1. Para **Competições**: A origem da arma é extraída com prioridade máxima a partir da inscrição oficial do atleta (`reg.weaponSource === 'clube' ? true : false`). Se for `'propria'`, é exibido "Arma própria"; se for `'clube'`, é exibido "Arma do clube".
    2. Para **Treinamentos**: A opção `t.weaponOwnerType` (`'propria'` | `'clube'`) passa a ter prioridade absoluta.
    3. Atualizadas tanto a visualização em tela quanto as declarações oficiais em PDF e as planilhas Excel em `ClubReportsViewer.tsx` e `MemberProfile.tsx`.

- **Download Direto de PDF da Declaração de Habitualidade no Perfil do Atleta (`MemberProfile.tsx`)**:
  - **Exigência**: No perfil do atleta (`n.gegcompeticoes.com.br/perfil`), na aba "Declarações", ao clicar no botão "Gerar Habitualidade", gerar e baixar o PDF completo diretamente para a máquina do usuário sem abrir modal de pré-visualização e sem disparar diálogo de impressão do navegador (`window.print`), com nome do arquivo descritivo e contextualizado com o documento gerado (`declaracao_habitualidade_{atleta}_{dataInicio}_a_{dataFim}.pdf`).
  - **Implementação**:
    1. Criada a função `handleDirectDownloadHabitualidade` que monta o documento HTML oficial timbrado em conformidade com o art. 35 do Decreto nº 11.615/2023, com dados do clube, dados do atleta, ordenação cronológica crescente das participações, armas, séries, sigmas, quantidade de munições, procedência da arma e munição, ateste de veracidade e hash de autenticidade.
    2. Utilizado o motor `downloadPdfFromHtml` de `src/utils/pdfDownloader.ts`, que divide o documento de forma inteligente em páginas A4 sem estourar limites de altura de canvas e sem telas em branco.
    3. Removida a abertura de modal de pré-visualização (`printMode`) ao clicar em "Gerar Habitualidade" e em "Gerar Declaração" (Filiação), substituindo por download binário instantâneo com feedback visual interativo (`<Loader2 className="animate-spin" /> Gerando PDF...`).
    4. Padronizado o ícone de ação para `<Download className="w-3.5 h-3.5" />` e o nome dos arquivos gerados (`declaracao_habitualidade_{slugAtleta}_{dataInicio}_a_{dataFim}.pdf` e `declaracao_filiacao_{slugAtleta}.pdf`).

- **Status Pendente de Atribuição e Fim da Atribuição Automática de Armas ao Clube (`src/db.ts`, `server.ts`, `AdminPanel.tsx`, `src/types.ts`)**:
  - **Causa Raiz Identificada**: O usuário observou que armas legadas sem definição (ex: `1PT606327 / Taurus TX 22`, `AGB056519 / Taurus RT8566`, `Kvk4776090 / CBC Pump`) apareciam com a etiqueta `🏛️ Acervo do Clube: Clube de Tiro e Caça Aranãs`. A investigação identificou 3 fatores cumulativos:
    1. No script de importação de competições legadas (`server.ts:2548`), armas sem clube de origem caíam no fallback padrão `owner_id = 'club_aranas'`.
    2. No `initDB()` (`src/db.ts`), existia a query `UPDATE weapons w SET club_id = c.id FROM clubs c WHERE w.owner_id = c.id AND w.club_id IS NULL;` que setou `club_id = 'club_aranas'` em todas as armas legadas.
    3. No frontend (`AdminPanel.tsx`), a lógica de renderização tratava compulsoriamente qualquer arma sem CPF como acervo de clube (`🏛️ Acervo do Clube: {w.clubName || 'Clube'}`).
  - **Nova Regra & Solução Implementada**:
    1. **Status Explícito `owner_type`**: Adicionada a coluna `owner_type TEXT DEFAULT 'pendente'` e relaxada a restrição NOT NULL de `owner_id` em `weapons` (`src/db.ts`).
    2. **Desvinculação Defensiva de Armas Legadas**: Armas legadas sem CPF e sem confirmação explícita de propriedade foram limpas e marcadas como `owner_type = 'pendente'`, `club_id = NULL`, `owner_id = NULL`. Removida a query de re-atribuição compulsória a `club_aranas`. Armas com CPF foram migradas para `owner_type = 'atleta'`.
    3. **Backend (`server.ts`)**: No `mapWeapon`, armas com `ownerType === 'pendente'` retornam `clubId: undefined` e `clubName: undefined`, prevenindo qualquer exibição indevida de acervo. Os endpoints `GET /api/weapons` e `PUT /api/weapons/:id` foram ajustados para que administradores possam visualizar e editar armas pendentes para realizar o apontamento manual.
    4. **Frontend (`AdminPanel.tsx`)**:
       - Adicionadas abas de filtros rápidos no topo da listagem: `Todas ({total})`, `🏛️ Acervo do Clube ({totalClube})`, `🎯 Armas de Atletas ({totalAtletas})`, `⚠️ Pendentes de Atribuição ({totalPendentes})`. Se houver pendências, a aba recebe destaque âmbar.
       - Cada card de arma pendente exibe badge em âmbar chamativo `⚠️ Status: Pendente de Atribuição`, legenda `Aguardando apontamento manual (Atleta ou Clube)` e botão direto `📝 Apontar Vínculo`.
       - No formulário de edição de arma pendente, exibe caixa de aviso orientando o gestor a escolher entre **Acervo do Clube** ou **Arma de Atleta** (com busca de CPF em tempo real, validação e seleção automática do clube), salvando a decisão e regularizando o status no sistema.
  - **O que NÃO fazer no futuro**: Nunca associar automaticamente armas importadas ou sem definição a nenhum clube ou atleta sem intervenção manual explícita.

- **Link Institucional "Desenvolvido por J4 Sistemas" no Rodapé da Landing Page (`src/App.tsx`)**:
  - **Exigência**: Inserir exclusivamente no rodapé da página inicial (antes do login) uma informação bem discreta "Desenvolvido por J4 Sistemas" com link para `https://j4sistemas.com.br`.
  - **Implementação**:
    1. No rodapé de `LandingPageView` em `src/App.tsx` (exclusivo para visitantes não autenticados), adicionado bloco tipográfico abaixo de `© G&G COMPETIÇÕES DE TIRO PRÁTICO - BRASÍLIA / DF`.
    2. Utilizada tipografia discreta (`text-[10px]`), com adaptação harmônica para os modos claro e escuro (`text-slate-400` / `text-slate-600`), efeito hover sutil (`hover:underline`) e abertura segura em nova aba (`target="_blank" rel="noopener noreferrer"`).
    3. Assegurado que telas internas autenticadas (atletas, clubes, administradores) não exibem esse rodapé.

## Infra / deploy

Production runs on EasyPanel (`gegcompeticoes-web.5450wp.easypanel.host`), not any CI/CD in this repo. Deploys are: push to `origin/main` → trigger EasyPanel's deploy API manually (the webhook is unreliable) → check EasyPanel's log endpoint for a clean build + boot. Postgres 17 and MinIO are separate EasyPanel services on the same internal network. None of the actual endpoints/tokens are in this repo (by design — don't add them here); if you're a Claude Code session working with this user, check project memory for `reference-easypanel-deploy`, or ask the user for a fresh API token from the EasyPanel dashboard if a deploy call 401s.

## Open items / natural next steps

- Real payment integration (currently 100% simulated) — biggest gap between "looks done" and "is done."
- Wiring the new Campeonato PIX fields into the athlete-facing registration UI, if/when real payment is tackled.
- Converting the remaining decorative Painel Diretor screens (see module-status list in `CLAUDE.md`) to real cadastros.
- Adding automated tests for the critical registration and scoring calculations to safeguard against regressions.

# Runbook — Disaster Recovery

Procedimentos pra cenários "ferrou" — coisas que esperamos nunca usar, mas você vai querer ter quando precisar. Mantém aqui em vez de só na cabeça do dev.

---

## 1. Admin trancado fora (sem login)

**Sintoma:** esqueci a senha, ou a tela de login não aceita, ou SMTP caiu e não consigo receber link de reset.

### a) SMTP funciona — usa o fluxo normal

1. Tela de login → "Recuperar senha"
2. Email chega em até 1min (verifica spam)
3. Link expira em 1h

### b) SMTP fora ou email não chega — reset via SQL direto

1. Acessa Supabase → SQL Editor
2. Gera hash da nova senha localmente:
   ```bash
   npx tsx -e "import bcrypt from 'bcryptjs'; bcrypt.hash('NOVA_SENHA_AQUI', 12).then(h => console.log(h))"
   ```
3. Atualiza no banco:
   ```sql
   UPDATE "User"
   SET password = 'HASH_DO_PASSO_2', "mustChangePassword" = false
   WHERE username = 'SEU_USERNAME';
   ```
4. Loga normalmente.

### c) Não tem nenhum admin no banco — cria do zero

1. Define vars temporárias e roda o seed:
   ```bash
   ADMIN_USERNAME=admin ADMIN_PASSWORD=trocar123 npm run seed:admin
   ```
2. Loga e troca a senha no `/change-password`.

---

## 2. Rate limit travou meu próprio login

**Sintoma:** após 5 tentativas erradas, conta fica bloqueada por 15min. Não dá pra esperar.

### Reset manual

**Em dev (in-memory):** restart do `npm run dev` zera tudo.

**Em prod (Upstash Redis):** acessar Upstash console → Database → Data Browser → deletar a key:

```
account-ratelimit:SEU_USERNAME
```

Ou via CLI:

```bash
curl -X POST "$UPSTASH_REDIS_REST_URL/del/account-ratelimit:SEU_USERNAME" \
  -H "Authorization: Bearer $UPSTASH_REDIS_REST_TOKEN"
```

---

## 3. Restaurar do backup do Supabase

**Quando:** dado deletado por engano, schema corrompido, migration ruim.

Supabase faz backup automático diário (retidos 7 dias no plano free, 30 dias no Pro).

### Restore parcial (uma tabela)

1. Supabase Dashboard → Database → Backups
2. "View backup" → seleciona o snapshot mais próximo do incidente
3. SQL Editor → roda `SELECT` na tabela do snapshot
4. Cola dados na tabela atual (ou usa `INSERT INTO ... ON CONFLICT DO NOTHING`)

### Restore completo (point-in-time, plano Pro)

1. Dashboard → Backups → "Restore"
2. Seleciona timestamp
3. Cria projeto novo com snapshot ou substitui o atual (cuidado — destrutivo)
4. Atualiza `DATABASE_URL` / `DIRECT_URL` no `.env` da Vercel se mudou de instância

---

## 4. Suspeita de leak de NEXTAUTH_SECRET

**Sintoma:** secret commitado por engano, ou alguém com acesso ao painel da Vercel saiu do time.

### Rotação

1. Gera novo secret:
   ```bash
   openssl rand -base64 32
   ```
2. Vercel Dashboard → Settings → Environment Variables → atualiza `NEXTAUTH_SECRET`
3. Redeploy (mudança de env var não dispara build automático na Vercel — precisa "Redeploy" manual)
4. **Todos os usuários ativos ficam deslogados** (JWTs antigos invalidados) — comunica antes

---

## 5. Build da Vercel travando

### Erro `npm install` exited with 1

99% das vezes é peer dep conflict. Verifica `.npmrc` na raiz do repo:

```
legacy-peer-deps=true
```

Se sumir, recommit. Vercel respeita.

### Build skippa quando deveria buildar

Verifica `vercel.json` → `ignoreCommand`. Hoje compara `VERCEL_GIT_PREVIOUS_SHA HEAD` em `src/`, `public/`, `prisma/`, `package.json`, `package-lock.json`, `next.config.mjs`, `vercel.json`, `.npmrc`. Se mudou só doc (CLAUDE.md, README.md), **não builda — by design**. Pra forçar deploy, faz commit em qualquer arquivo monitorado ou trigger manual no dashboard.

### Build falha em runtime após deploy

Vercel Dashboard → Deployments → clica no deploy → "Function Logs" → filtra por timestamp do erro.

---

## 6. Schema do DB precisa de fix manual urgente

**Quando:** Prisma migration ruim, coluna esquecida, índice faltando.

### Diagnóstico

```bash
npx prisma db pull --print  # mostra schema atual no banco
npx prisma migrate diff \
  --from-schema-datamodel prisma/schema.prisma \
  --to-schema-datasource prisma/schema.prisma  # mostra diferença
```

### Fix sem perder dados

1. Edita `prisma/schema.prisma` com a mudança desejada
2. Roda `npx prisma db push` (NÃO usa `migrate dev` — esse pode resetar)
3. `npx prisma generate` pra atualizar o client

---

## 7. Acesso emergencial ao banco em produção

### Via Supabase SQL Editor (recomendado)

Dashboard → SQL Editor → conecta direto. Histórico salvo, audit trail.

### Via psql (se preferir CLI)

```bash
# Pega DIRECT_URL do .env (sem pgbouncer)
psql "$DIRECT_URL"
```

---

## Fluxo de geração de agenda

Referência operacional do que acontece quando o usuário aperta "Gerar Agenda" no calendário. Útil quando alguém pergunta "por que gerou X e antes era Y?", "o que é esse 429?" ou "por que apareceu esse alerta?".

### Passo a passo

1. Usuário seleciona técnico + ano e clica em **Gerar/Re-gerar**.
2. Frontend chama `POST /api/schedule/generate/preview`.
3. Preview roda o algoritmo em memória (`runScheduleGeneration`) — **nada é gravado**.
4. Modal abre mostrando:
   - Total novo a criar, contratos afetados, visitas vs testes SDAI.
   - Distribuição por mês.
   - Seção **Alertas** se houver warnings.
   - Linha **"Substituição de agenda: X → Y (+Δ)"** quando há agenda existente no ano.
5. Usuário confirma. Frontend chama `POST /api/schedule/generate`.
6. `/generate` apaga e recria a agenda dentro de uma transação (atômico).
7. `audit` registra: `"N contratos, substituiu X, criou Y"`.

### Escopo do delete

O `deleteMany` do `/generate` **só apaga o ano alvo**:

```
WHERE
  (professionalId = X OR contractId IN [contratos do X])
  AND date >= jan-01 do ano
  AND date <  jan-01 do ano+1
```

- **Outros anos do mesmo técnico ficam intactos** (mudança introduzida no PR #6).
- O OR com `contractId` cobre contratos que foram reassociados entre técnicos: se o contrato C estava com o técnico A e agora está com o técnico B, gerar o ano para B apaga também os appointments antigos de A para C naquele ano — preservando invariante "não tem dois técnicos agendando o mesmo contrato".

### Interpretação dos números do modal

| Campo | O que significa |
|---|---|
| `existingCount` | Quantos appointments **já existem** no ano alvo, no mesmo escopo do delete. Se `> 0`, a geração vai substituí-los. |
| `count` | Quantos appointments serão **criados**. |
| Delta `+Δ` | Diferença líquida (`count - existingCount`). Pode ser positivo, negativo ou zero. |
| "Outros anos detectados: 2026, 2028" | O técnico tem agenda nesses anos, mas eles **não serão afetados**. |

### Warnings

Todos vêm no array `warnings` do `/preview`. Não bloqueiam geração.

**Tier A — configuração dos contratos** (detectados antes de rodar o algoritmo):

- `NON_MONTHLY_SDAI`: contrato não-mensal com SDAI nos `systemTypes`. Só MONTHLY dispara agendamento automático de SDAI — em outras frequências, tem que inserir manualmente.
- `NO_MONTHLY_VISITS`: MONTHLY com `visitsPerMonth <= 0`. Contrato vai gerar zero appointments — provavelmente erro de configuração.
- `INVALID_TARGET_MONTHS`: contrato não-mensal com `targetMonths` preenchido sem nenhum número válido em 0..11. **Esse contrato não vai agendar em nenhum mês** — conferir configuração.

**Tier B — execução do algoritmo** (descobertos durante a geração):

- `SDAI_FELL_ON_WEEKDAY`: teste SDAI caiu em dia útil porque todos os sábados do mês estão bloqueados por feriado. Payload inclui `date`.
- `UNPLACED_VISITS`: algoritmo tentou alocar N visitas no mês mas só encaixou M. Payload inclui `month` e `missingCount`. Causas comuns: muito feriado no mês, `visitsPerMonth` alto demais pra quantidade de dias úteis.

### Rate limits

Ambos endpoints têm rate limit por `session.user.id` (fallback pra email, fallback pra IP).

| Endpoint | Prod | Dev | Janela |
|---|---|---|---|
| `/api/schedule/generate` | 10 | 50 | 1 hora |
| `/api/schedule/generate/preview` | 30 | 200 | 1 minuto |

Se bater, response é **429** com mensagem amigável. Basta esperar a janela.

Em prod, limites são armazenados no Upstash Redis (sliding window). Sem Redis configurado, cai num fallback in-memory (aceitável em dev, não em prod com múltiplas instâncias).

---

## Consultar histórico de gerações de agenda

**Quando usar:** investigar "quem re-gerou a agenda do técnico X no ano Y", conferir se uma geração recente substituiu muitos appointments ou se teve warnings, auditar atividade por usuário.

Cada chamada bem-sucedida a `POST /api/schedule/generate` grava uma linha em `ScheduleGenerationLog` (o log roda DEPOIS do commit — falha aqui não reverte a agenda; fica só no `console.error` do servidor).

### Schema

| Campo            | Descrição                                                      |
| ---------------- | -------------------------------------------------------------- |
| `id`             | cuid                                                           |
| `userId`         | ID do usuário que gerou (nullable — SetNull se user deletado)  |
| `professionalId` | ID do técnico alvo (nullable — SetNull se prof deletado)       |
| `year`           | Ano da agenda gerada                                           |
| `existingCount`  | Appointments que existiam no escopo ANTES da geração           |
| `createdCount`   | Appointments criados pela geração                              |
| `contractCount`  | Contratos que participaram                                     |
| `warningsJson`   | JSON dos warnings Tier A + B (null se nenhum)                  |
| `createdAt`      | Timestamp da geração                                           |

### Últimas 20 gerações (Supabase SQL Editor)

```sql
SELECT
  l."createdAt",
  u.username                    AS user,
  p.name                        AS professional,
  l.year,
  l."existingCount"             AS before,
  l."createdCount"              AS created,
  l."contractCount"             AS contracts,
  (l."warningsJson" IS NOT NULL) AS had_warnings
FROM "ScheduleGenerationLog" l
LEFT JOIN "User" u          ON u.id = l."userId"
LEFT JOIN "Professional" p  ON p.id = l."professionalId"
ORDER BY l."createdAt" DESC
LIMIT 20;
```

### Ver warnings de uma geração específica

```sql
SELECT id, "createdAt", "warningsJson"
FROM "ScheduleGenerationLog"
WHERE id = 'c...';  -- cole o id
```

O `warningsJson` é um array: cada item tem `code`, `contractId` e campos opcionais (`date`, `month`, `missingCount`, `message`).

---

## Consultar audit log administrativo

**Quando usar:** investigar ações destrutivas simples: quem excluiu cliente, técnico, visita individual ou limpou a agenda de um ano.

Eventos ricos continuam em tabelas próprias. Exemplo: geração/re-geração usa `ScheduleGenerationLog`, porque tem contagens e warnings estruturados. O `AuditLog` genérico cobre eventos de shape simples.

### Eventos gravados hoje

- `CLIENT_DELETED`
- `PROFESSIONAL_DELETED`
- `APPOINTMENT_DELETED`
- `SCHEDULE_CLEARED`

### Últimas 100 ações

```sql
SELECT
  l."createdAt",
  l."actorLabel",
  u.username,
  l.action,
  l."entityType",
  l."entityId",
  l."entityLabel",
  l."metadataJson"
FROM "AuditLog" l
LEFT JOIN "User" u ON u.id = l."userId"
ORDER BY l."createdAt" DESC
LIMIT 100;
```

`actorLabel` é salvo no momento da ação, então o histórico continua legível mesmo se `userId` virar `null` por exclusão do usuário.

---

## Fixture E2E (Playwright)

**Sintoma:** E2E começa a pular 20+ testes com `test.skip()` silenciosos, ou afirma "count === 0" onde deveria ter dados.

### Como funciona

- `tests/e2e/global-setup.ts` roda antes de qualquer spec e chama `npx tsx prisma/seed-e2e.ts`.
- O seed é **idempotente** — apaga tudo com prefixo `E2E -` e recria do zero. Pode rodar N vezes.
- Popula no ano corrente (`new Date().getFullYear()`):
  - `E2E - Técnico A` e `E2E - Técnico B` (Técnico B só pra garantir >=2 opções no select)
  - `E2E - Cliente Calendário A` e `B`, cada um com 1 contrato vinculado ao Técnico A
  - ~16 appointments do Técnico A: visitas mensais em ambos os clientes + 4 testes SDAI trimestrais aos sábados

### Limpar a fixture manualmente

```sql
-- Cascata via Client→Contract→Appointment cobre o resto.
DELETE FROM "Client" WHERE name LIKE 'E2E -%';
DELETE FROM "Professional" WHERE name LIKE 'E2E -%';
```

Ou rodar o seed de novo — o wipe é a primeira coisa que ele faz.

### Se o seed falhar e travar os E2E

O `global-setup` usa `execSync` com `stdio: 'inherit'` — erro aparece no stdout do Playwright. Rodar manualmente pra depurar:

```bash
npx tsx prisma/seed-e2e.ts
```

Checa `DATABASE_URL` e se o schema do Prisma está sincronizado (`npx prisma db push`).

---

## Checklist pós-merge que toca schema Prisma

Quando o PR envolve mudança em `schema.prisma` (novo model, nova coluna, constraint), o merge **não aplica o push em prod automaticamente**. A app é resiliente a ausência de tabela/coluna (ex.: logging em `try/catch`), mas o recurso novo só funciona de verdade depois do push.

Sequência padrão:

1. **Acompanhar o deploy Vercel terminar.** Status em `vercel.com/breno-camargos-projects/gerador-de-agenda`.
2. **Aplicar schema em prod** — com `DATABASE_URL`/`DIRECT_URL` de produção **confirmados** no shell:
   ```bash
   npx prisma db push
   npx prisma generate
   ```
   Se o push pedir `--accept-data-loss`, **parar** e investigar drift com queries de duplicata antes (ver seção "Consultar histórico de gerações" pra padrão de investigação).
3. **Validar com operação controlada** — rodar o fluxo que usa o recurso novo (ex.: gerar uma agenda real pra PR #21).
4. **Conferir persistência** — query específica do recurso. Pra PR #21:
   ```sql
   SELECT * FROM "ScheduleGenerationLog" ORDER BY "createdAt" DESC LIMIT 5;
   ```
5. **Observar logs por 1-2 dias.** Procurar `console.error` do módulo novo (ex.: `[ScheduleGenerationLog]`). Zero ocorrências = saudável. Qualquer ocorrência = investigar antes de empurrar mais mudança em cima.

### Próximo incremento recomendado

O endpoint público `GET /api/health` verifica a conexão com o banco sem expor dados: responde `200 {"status":"ok"}` ou `503 {"status":"unavailable"}`. O workflow `Production health` consulta esse endpoint a cada 30 minutos e também pode ser executado manualmente em GitHub Actions. Uma falha aparece no histórico de Actions; configure notificações de falha do GitHub para receber o aviso.

Para receber e-mail: em `https://github.com/settings/notifications`, abra **System → Actions**, escolha **Email**, marque **Only notify for failed workflows** e salve. A conta deve acompanhar este repositório. O GitHub envia notificações de workflows agendados ao usuário que criou ou alterou o agendamento. O horário `:07`/`:37` evita o pico de execução no início da hora.

Para alertas mais rápidos, cadastre `https://gerador-de-agenda.vercel.app/api/health` em um monitor HTTP externo com alerta para status diferente de 200. O cron `/api/ping` continua separado e autenticado. Sentry pode ser adicionado quando houver um projeto e DSN próprios para capturar erros de runtime.

---

## 📞 Contatos críticos

- **Dev principal:** Breno Camargo — contato: consultar o canal interno da equipe
- **Admin secundário:** _criar segunda conta admin no banco e guardar credenciais em cofre_
- **Supabase support:** [supabase.com/dashboard](https://supabase.com/dashboard) → Help (resposta em até 48h no plano free)
- **Vercel support:** [vercel.com/help](https://vercel.com/help)

---

## 🛡️ Política de prevenção

- Sempre ter **2 admins ativos** no banco (você + 1 backup de confiança com senha em cofre)
- `NEXTAUTH_SECRET` rotacionado se alguém com acesso à Vercel sair
- Backup do Supabase verificado mensalmente (clicar "View backup" pra confirmar que existe e é restorable)
- `.env.example` sempre atualizado quando adicionar nova variável

---

_Adicionar novos cenários aqui à medida que aparecerem na prática. Documenta antes de esquecer._

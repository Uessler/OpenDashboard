# OpenDashboard: deploy

Este guia sobe o OpenDashboard em produção com Docker. A escolha de hospedagem, de provedor de e-mail e de armazenamento de arquivos ainda está em aberto. As partes que dependem dela ficam atrás de variáveis de ambiente e de ports (ADR 0004 e 0007).

## Como as peças se encaixam

```
navegador ──HTTPS──▶ caddy (TLS) ──▶ web (nginx: SPA + proxy) ──▶ api (Spring Boot) ──▶ postgres
cliente MCP ─HTTPS─▶ caddy ──▶ web /mcp ──▶ mcp (Node) ──▶ api
                                                                        │
                                                                        ├──▶ SMTP
                                                                        └──▶ volume de anexos
```

- **Mesma origem:** o navegador fala só com o `web`. O nginx serve a SPA e repassa `/api`, `/oauth2`, `/login/oauth2` e `/logout` para a `api`, com os headers `X-Forwarded-*`. Não existe CORS. A `api` não é publicada para fora.
- **TLS:** o `deploy/compose.prod.yml` já traz um **Caddy**, que pega e renova o certificado do Let's Encrypt sozinho para o `APP_DOMAIN`. Só ele publica portas (80 e 443). Se você trocar o Caddy por outro proxy (Traefik ou o balanceador do provedor), esse proxy precisa:
  - repassar `X-Forwarded-Proto` e `X-Forwarded-Host`;
  - não fazer buffer de `text/event-stream` (o tempo real usa SSE, ADR 0003);
  - aceitar conexões longas, de 30 min ou mais.
- **Uma instância da API:** o tempo real circula em memória. Para rodar várias instâncias, antes é preciso o adapter `LISTEN/NOTIFY` do `RealtimePublisher` (ADR 0003), e os anexos precisam ir para um storage compartilhado.

## Imagens

| Imagem | Origem | Porta | Observações |
|---|---|---|---|
| `api` | `backend/Dockerfile` | 8080 | JRE 25, usuário sem privilégios. `HEALTHCHECK` em `/actuator/health/liveness`. Anexos em `/data/attachments` |
| `web` | `frontend/Dockerfile` | 8080 | nginx sem root. A `api` é definida por `API_UPSTREAM` e o `mcp` por `MCP_UPSTREAM`. Fallback da SPA, headers de segurança e cache de assets |
| `mcp` | `mcp/Dockerfile` | 3100 | Node sem root. `HEALTHCHECK` em `/healthz`. Não guarda dados nem segredos, só precisa de `API_BASE_URL` (ADR 0008) |

A CI constrói as duas imagens a cada push, sem publicar. Escolher o registry é parte da decisão de hospedagem.

## Variáveis de ambiente da API

Com o perfil `prod` (`SPRING_PROFILES_ACTIVE=prod`), a API **não sobe** se faltar alguma variável obrigatória.

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DB_URL`, `DB_USER`, `DB_PASSWORD` | sim | Conexão JDBC com o Postgres 17 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | sim | Credenciais OAuth do Google |
| `INVITATION_TOKEN_SECRET` | sim | Chave HMAC dos convites (ADR 0006), com pelo menos 32 bytes. Gere com `openssl rand -base64 48`. **Trocar a chave invalida os convites pendentes** |
| `APP_BASE_URL` | sim | URL pública, sem barra no final. É usada nos links dos e-mails |
| `MAIL_FROM` | sim | Remetente dos e-mails |
| `SMTP_HOST`, `SMTP_PORT` | sim | Servidor SMTP |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | não | Autenticação SMTP. Liga quando o usuário estiver preenchido |
| `SMTP_STARTTLS` | não | `true` ativa e exige STARTTLS |
| `ATTACHMENTS_DIR` | não | Pasta dos anexos. Na imagem, é `/data/attachments` |
| `INVITATION_MAX_EMAIL_ATTEMPTS` | não | Tentativas de envio de cada convite (padrão 5) |
| `TZ` | não | Use `UTC`. A aplicação grava e mostra tudo em UTC |

O perfil `dev` e o dev-login **não** podem estar ativos em produção. Um teste garante que o dev-login responde 404 fora de `dev` e `test`.

## Google OAuth

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto.
2. Em *APIs e serviços → Tela de consentimento OAuth* (ou *Google Auth Platform*), configure o app como **Externo**, com nome, e-mail de suporte e o domínio autorizado. Os escopos que usamos (`openid`, `email` e `profile`) não exigem verificação do Google.
   - No modo **Testing**, só os e-mails cadastrados como testadores entram, até 100 pessoas.
   - Para qualquer conta Google entrar, clique em **Publicar app**.
3. Em *Credenciais*, crie um **ID do cliente OAuth** do tipo "Aplicativo da Web", com:
- **Origem JavaScript autorizada:** `APP_BASE_URL`;
- **URI de redirecionamento autorizado:** `APP_BASE_URL` + `/login/oauth2/code/google`.

O Spring monta esse redirect a partir dos headers `X-Forwarded-*` (`server.forward-headers-strategy=framework`). Se o proxy não repassar esses headers, o Google recusa o login com `redirect_uri_mismatch`.

## Exemplo com Docker Compose (uma máquina)

Os arquivos ficam em `deploy/`: `compose.prod.yml`, `Caddyfile`, `.env.prod.example` e `backup.sh`. As imagens são construídas na própria máquina, em x86_64 ou ARM64.

```bash
cp deploy/.env.prod.example deploy/.env.prod     # preencha; o .env.prod não vai para o git
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod up -d --build
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod ps   # api, web e postgres "healthy"
```

- O DNS do `APP_DOMAIN` precisa apontar para a máquina **antes** de subir. Senão, o Caddy não consegue o certificado e tenta de novo depois.
- As migrations do Flyway rodam sozinhas quando a API sobe. O schema nunca é alterado à mão.
- **Para atualizar:** `git pull` e o mesmo `up -d --build`.

## Passo a passo: Oracle Cloud (ARM, Always Free)

Os limites do Always Free mudam. Em 2026, vários relatos falam em **2 OCPUs e 12 GB de RAM** no total para as VMs Ampere A1. Confira o valor atual no console antes de criar a máquina. O OpenDashboard roda com folga em **1 OCPU e 6 GB**.

1. **Conta:** crie a conta em https://www.oracle.com/cloud/free/. A Oracle pede cartão para verificação. Escolha uma *home region* próxima, como São Paulo ou Vinhedo. Ela não muda depois.
2. **Máquina:** em *Compute → Instances → Create instance*:
   - imagem **Ubuntu 24.04** (aarch64) e shape **VM.Standard.A1.Flex**, com 1 ou 2 OCPUs e 6 a 12 GB de RAM, dentro do limite gratuito;
   - na rede, deixe criar a VCN com sub-rede pública e IP público;
   - adicione a sua chave SSH pública (`~/.ssh/id_ed25519.pub`).

   Se aparecer *Out of capacity*, tente outro *availability domain* ou um shape menor, ou tente de novo mais tarde.
3. **Firewall da Oracle:** em *Networking → Virtual cloud networks → (sua VCN) → Security Lists → Default*, adicione regras de entrada TCP **80** e **443**, e UDP 443 (opcional, para HTTP/3), com origem `0.0.0.0/0`. **Não** abra 5432, 8080 nem 8025.
4. **Firewall do Ubuntu da Oracle:** a imagem vem com `iptables` bloqueando tudo, menos o SSH. Na VM, rode:
   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```
5. **DNS:** no painel do seu domínio, crie um registro **A** do subdomínio (por exemplo, `tarefas`) apontando para o IP público da VM. Confira com `dig +short tarefas.seudominio.com`.
6. **Docker:**
   ```bash
   ssh ubuntu@<ip-da-vm>
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker ubuntu && exit     # entre de novo para valer o grupo
   ```
7. **Código e configuração:**
   ```bash
   git clone https://github.com/Uessler/OpenDashboard.git && cd OpenDashboard
   cp deploy/.env.prod.example deploy/.env.prod && chmod 600 deploy/.env.prod
   nano deploy/.env.prod
   ```
   - Preencha o domínio e o e-mail do Let's Encrypt.
   - Gere senhas novas com `openssl rand -base64 32` e `openssl rand -base64 48`.
   - Preencha as credenciais do Google (seção abaixo) e o SMTP.
8. **Subir:** rode o `up -d --build` da seção anterior. O primeiro build na ARM leva alguns minutos, por causa do Gradle e do pnpm. Depois, abra `https://<APP_DOMAIN>`.
9. **Backup diário:** rode `crontab -e` e adicione:
   ```
   30 3 * * * /home/ubuntu/OpenDashboard/deploy/backup.sh >> /home/ubuntu/backup.log 2>&1
   ```
   O backup fica na própria VM. Copie de tempos em tempos para fora dela, com `scp` ou rclone para um storage.

**Atenção às regras do Always Free:** a política da Oracle prevê recuperar instâncias gratuitas **ociosas**, com CPU, rede e memória baixas por 7 dias. Um sistema com pouco uso pode cair nessa regra. Confira a política atual na documentação da Oracle. Contas *Pay As You Go* não têm essa recuperação, mas aí o uso acima do limite gratuito é cobrado. Mantenha o backup em dia.

## Saúde e logs

- **Health:**
  - `GET /actuator/health/liveness` mostra se o processo está vivo;
  - `GET /actuator/health/readiness` mostra se está pronto para tráfego, o que depende do banco;
  - o SMTP fora do ar não derruba o readiness. Os e-mails ficam na fila e são reenviados.
- **Logs:**
  - no perfil `prod`, saem em JSON (ECS), um por linha, na saída padrão;
  - toda requisição tem um `requestId`, que vem do header `X-Request-Id` ou é gerado, e é devolvido na resposta;
  - os logs não gravam e-mails, tokens nem conteúdo de comentários.

## Backup e restauração

O que precisa de backup:
1. **Postgres:** `pg_dump -Fc` diário, com retenção conforme a política da equipe. As sessões, as filas de e-mail e o histórico ficam no banco.
2. **Volume de anexos** (`/data/attachments`): copie no mesmo horário do dump. A chave de cada arquivo é `tasks/{taskId}/{attachmentId}`. Um anexo cujo arquivo sumiu responde 404 no download, sem quebrar a tarefa.
3. **Segredos:** `INVITATION_TOKEN_SECRET` e as credenciais do Google, guardados fora do servidor.

O `deploy/backup.sh` faz os itens 1 e 2: grava `db-<data>.dump` e `attachments-<data>.tar.gz` e apaga os arquivos com mais de 14 dias (`KEEP_DAYS`).

Para restaurar, a ordem é: Postgres, depois os anexos, e por fim a API, com a mesma versão de imagem ou uma mais nova.

```bash
C="docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod"
$C stop api
$C exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < db-<data>.dump
$C run --rm --no-deps -T --entrypoint sh api -c 'rm -rf /data/attachments/* && tar -C /data -xzf -' < attachments-<data>.tar.gz
$C start api
```

## Retenção automática

| Dado | Regra |
|---|---|
| Entregas de e-mail concluídas (`notification_deliveries`) | apagadas depois de 30 dias |
| Publicações concluídas do Event Publication Registry | apagadas na conclusão (ou por job) |
| Convites expirados ou revogados | apagados depois de 30 dias |

## Checklist antes de subir

- [ ] `SPRING_PROFILES_ACTIVE=prod`, sem `dev` nem `test`.
- [ ] Todas as variáveis obrigatórias preenchidas, e o `deploy/.env.prod` fora do git.
- [ ] `INVITATION_TOKEN_SECRET` novo, gerado só para produção.
- [ ] Redirect do Google cadastrado com a URL pública exata.
- [ ] DNS do `APP_DOMAIN` apontando para a máquina, e só as portas 80 e 443 abertas (firewall do provedor e da máquina).
- [ ] SMTP testado: um convite enviado chega na caixa de entrada.
- [ ] `deploy/backup.sh` agendado no cron, com uma cópia fora da máquina e uma restauração testada.
- [ ] `readiness` em `UP` e a run da CI do commit implantado verde.

## Pendente com o usuário

- **Hospedagem:** a primeira tentativa é a Oracle Cloud ARM (Always Free), pelo passo a passo acima. O plano B é uma VM pequena paga, como a Hetzner, com o mesmo compose.
- **Provedor de e-mail:** qualquer SMTP com autenticação e STARTTLS.
- **Anexos:** o volume local atende uma instância. Para várias instâncias ou para não depender do disco, o caminho é um adapter de `FileStorage` para um storage de objetos (S3 ou compatível), sem mudar os casos de uso.

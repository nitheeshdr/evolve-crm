# Deploying the public showcase (Phase 5)

Target: one Linux VPS (e.g. 4 vCPU / 8 GB, Ubuntu 24.04) with a domain pointing at it.

## 1. Server preparation

```bash
# Docker + compose plugin
curl -fsSL https://get.docker.com | sh
# gVisor (user-space kernel for the sandbox container)
#   https://gvisor.dev/docs/user_guide/install/  then:
sudo runsc install && sudo systemctl restart docker
docker info | grep -i runtimes        # must list runsc
# Firewall: only SSH + web
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443 && sudo ufw enable
```

## 2. Configuration

```bash
git clone <your repo> /opt/evolve && cd /opt/evolve
./scripts/setup-env.sh            # generates every secret (never commit .env)
```

Edit `.env`:

| Key | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `APP_URL` | `https://crm.example.com` |
| `SITE_ADDRESS` | `crm.example.com` (Caddy gets TLS certificates automatically) |
| `EVOLVE_RESEARCH_MODE` | `false` (the worker refuses to start otherwise) |
| `EVOLVE_SEED_DEMO` | `false` |
| `DEMO_EXPIRE_HOURS` | `24` for a public demo |
| `JOBS_PER_TENANT_PER_DAY` | e.g. `5` (protects the LLM budget) |
| `GROQ_API_KEY` | your key |

## 3. Start

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose ps
curl -I https://crm.example.com/login     # expect 200 + HSTS + CSP headers
```

The production override closes the database and worker ports, runs the sandbox on `runsc`,
and adds memory limits and log rotation.

## 4. Backups

```bash
crontab -e
15 2 * * *  cd /opt/evolve && ./infra/scripts/backup.sh >> backups/backup.log 2>&1
```

Backups are `pg_dumpall` → gzip → AES-256 (key `BACKUP_PASSPHRASE`). **Test a restore**
before announcing the demo (command in the script header). Copy backups off the server.

## 5. Security checklist before going public (gate 5)

- [ ] `./scripts/check-secrets.sh` passes; `.env` is mode 600 and not in git
- [ ] `docker compose ps`: only the proxy publishes ports (80/443)
- [ ] `docker info` shows `runsc`; `docker inspect evolve-crm-sandbox-1 | grep Runtime` → runsc
- [ ] Headers: `curl -sI https://<domain>/login` shows CSP, HSTS, X-Frame-Options, nosniff
- [ ] TLS grade A on an external TLS scanner
- [ ] `npm audit --omit=dev --audit-level=high` clean
- [ ] Restore tested from an encrypted backup
- [ ] Email verification + an email provider configured before inviting real users
  (the demo shares invite links instead of sending email)

## 6. Updating

```bash
git pull && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

The worker applies platform migrations and rolls new **core** versions out to every tenant
at start (`upgradeAllTenants`). Run `tests/core-upgrade-experiment.mjs` against a staging
copy first to see which add-ons a core change would break.

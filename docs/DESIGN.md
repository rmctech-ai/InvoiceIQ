# InvoiceIQ Design Doc: AI Invoice Processing on AWS

Dec 1, 2026 · @Raul Cachola

## Summary

InvoiceIQ turns an emailed or scanned supplier invoice into a checked, approved accounting record in under 2 minutes, with a human in the loop for anything risky. It runs fully serverless on AWS, costs a few dollars a month when idle, and is built, tested and deployed only through Terraform and GitHub Actions.

**The business problem.** Accounts-payable teams in accounting firms, BPO back offices and SMBs re-type invoice data by hand. That is slow (5–10 minutes per invoice), error-prone, and lets duplicate or inflated invoices get paid.

**Who uses it.**

| Role | What they do | Access |
| --- | --- | --- |
| Clerk | Uploads invoices, fixes flagged fields | Cognito group `clerk` |
| Approver | Approves invoices above the limit (segregation of duties) | Cognito group `approver`, MFA required |
| Admin | Manages users, vendors, limits | Cognito group `admin`, MFA required |
| Engineer | Operates the platform | IAM Identity Center, no IAM users |

**What v1 ships.** Single-page PDF, JPG and PNG invoices; Textract extraction; Claude validation and categorisation; automatic approval below a confidence and amount threshold; a review queue; an approval step above the limit; export of approved invoices to an n8n webhook. **v2:** multi-page PDFs, SAP integration, email-in (forward invoices to an address).

**Success measures.**

| Measure | Target |
| --- | --- |
| Time from upload to decision | p95 under 2 minutes |
| Invoices auto-approved without edits | 70% or more on the test set |
| Duplicate invoices posted | 0 |
| Processing success (SLO) | 99% of uploads reach a final state within 10 minutes, over 30 days |
| Monthly cost when idle | under $5 |

## Decisions

Each decision below becomes an Architecture Decision Record (ADR) in `docs/adr/` of the repo.

| # | Decision | Choice | Why | Revisit when |
| --- | --- | --- | --- | --- |
| 1 | Region | ap-southeast-1 (Singapore); fallback us-east-1 | Closest to PH users and clients; Claude via the Bedrock APAC cross-region inference profile | A required service or model is missing there (check in milestone 0) |
| 2 | Invoice scope | Single page in v1 | Synchronous AnalyzeExpense keeps the workflow simple | v2: multi-page via StartExpenseAnalysis + SNS completion |
| 3 | Integration | n8n webhook in v1, SAP in v2 | n8n is already your tool; SAP needs a sandbox account | A client asks for SAP or Xero/QuickBooks |
| 4 | Environments | `dev` only, `prod` as a Terraform workspace later | Keeps cost near zero while building | Before any real client data |
| 5 | API type | API Gateway REST API, not HTTP API | REST supports WAF, request validation and usage plans | Never for this project |
| 6 | Compute | Lambda (Python 3.13, arm64) + Step Functions Standard | Pay per use, built-in retries, visual audit trail per invoice | Volume above \~100k invoices/month (consider Express workflows) |
| 7 | Lambda networking | Outside a VPC | Nothing private to reach; avoids NAT and endpoint cost; IAM controls access | A private database or on-prem link is added |
| 8 | Database | DynamoDB on-demand, single table | No servers, scales to zero, PITR | Complex reporting needs SQL (add Athena export) |
| 9 | AI | Textract AnalyzeExpense to extract, Claude Haiku on Bedrock to check | Textract is cheaper and more accurate on invoice layouts; Claude adds judgement | Accuracy below target on real invoices |
| 10 | IaC | Terraform with S3 remote state and native locking | The most requested IaC skill in job posts | Never |

## Architecture

An invoice passes a security check (WAF, token, malware scan), an AI check (Textract, Guardrails, Claude) and a rules check before anything is approved or exported.

> 📐 **Diagram (invoice flow · 4 layers, 16 components):** see the architecture diagram in the [README](../README.md) and step through it animated in the [live simulator](https://rmctech-ai.github.io/InvoiceIQ/).

Read left to right, top to bottom. Around every box run the governance and operations layers: CloudTrail, GuardDuty, Security Hub, Config, KMS, CloudWatch alarms, the dashboard and the canary.

## Components

Every resource below is created by Terraform and tagged `project=invoiceiq`, `env=dev`, `owner=rmctech-ai`.

| Layer | Service | Key configuration | Why |
| --- | --- | --- | --- |
| Edge | Route 53 | Hosted zone, alias to CloudFront, DNSSEC signing | Custom domain; DNSSEC stops DNS spoofing |
| Edge | ACM | Certificate in us-east-1 for CloudFront, DNS validation | HTTPS everywhere, auto-renewed |
| Edge | CloudFront | Origins: S3 site (OAC) and `/api/*` to API Gateway; HTTPS only, TLS 1.2+; response-headers policy (HSTS, CSP, X-Frame-Options); adds secret `x-origin-verify` header | One front door for site and API |
| Edge | AWS WAF (global) | AWS managed Core rule set, Known bad inputs, Amazon IP reputation; rate-based rule 100 req / 5 min per IP on `/api/auth*` and `/api/uploads`; logging to CloudWatch | Blocks OWASP-style attacks, credential stuffing, upload floods |
| Edge | Shield Standard | Automatic | Network DDoS protection, free |
| Identity | Cognito user pool | MFA (TOTP) required for approver/admin, optional for clerk; groups `clerk`, `approver`, `admin`; hosted UI with authorization code + PKCE; 15-minute access tokens; advanced password policy | Login without building auth |
| Identity | IAM Identity Center | Permission sets `ReadOnly`, `Operator`, `Admin`; MFA | Engineers never use IAM users or long-lived keys |
| API | API Gateway REST API (regional) | Cognito authorizer; request validators with JSON schemas; stage throttling 20 rps, burst 40; access logs; X-Ray on | Validates and limits before code runs |
| API | AWS WAF (regional) | One rule: allow only requests with the correct `x-origin-verify` header; rotated monthly from Secrets Manager | Closes "call the API directly and skip CloudFront" |
| API | API Lambdas | `create-upload`, `list-invoices`, `get-invoice`, `update-invoice`, `approve-invoice`; one IAM role each; Powertools for logging, tracing, metrics, validation | Small functions, least privilege |
| Intake | S3 `incoming` bucket | Block Public Access, SSE-KMS (CMK), versioning, bucket policy denies non-TLS and unencrypted PUTs, CORS only from the site domain, 7-day expiry | Uploads land somewhere safe |
| Intake | Presigned POST | 5-minute expiry; `content-length-range` 1 KB–10 MB; `Content-Type` in pdf/jpeg/png; key `tenant/{user}/{uuid}` | Nobody can upload huge or wrong files |
| Intake | GuardDuty Malware Protection for S3 | Scans every new object in `incoming`; tags result | Invoices are files from strangers |
| Intake | S3 `quarantine` bucket | Infected files moved here; no read for app roles; alarm on any object | Isolation and evidence |
| Workflow | EventBridge rule | Matches GuardDuty scan result `NO_THREATS_FOUND` | Only clean files start the workflow |
| Workflow | Step Functions Standard | States: Validate, Extract, Guard, Check, Rules, Route, Review (task token), Save, Publish; retries with backoff; catch to failure handler; 15-minute timeout | Visual audit trail per invoice |
| Workflow | Textract AnalyzeExpense | Called directly via SDK integration | Purpose-built for invoices |
| Workflow | Bedrock Guardrails | Prompt-attack filter HIGH, PII filter (mask), denied topics | Stops injected instructions in invoice text |
| Workflow | Claude Haiku on Bedrock | Temperature 0; tool-use with strict JSON schema; max 1,500 output tokens | Normalises fields, categorises, explains flags |
| Workflow | Rules Lambda | Recomputes totals, checks tax, duplicate lookup (vendor + invoice number + amount), approval limit | AI never has the final word on money |
| Data | DynamoDB `invoices` | On-demand, SSE-KMS (CMK), PITR, deletion protection; GSIs by status and by vendor | Records and queues |
| Data | DynamoDB `idempotency` | Powertools idempotency, 24-hour TTL | Same invoice never processed twice |
| Data | S3 `archive` bucket | Original + extracted JSON; Object Lock governance (dev 1 day, prod 1 year); lifecycle to Glacier Instant Retrieval after 30 days | Audit evidence, cheap storage |
| Data | AWS Backup | Daily DynamoDB backup, 35-day retention, vault lock; one restore tested | Recovery beyond PITR |
| Integration | EventBridge custom bus | `InvoiceProcessed`, `InvoiceApproved`, `InvoiceRejected`; archive 30 days | Loose coupling, replay after outages |
| Integration | API destination | n8n webhook; HMAC signature header; 10 req/s limit; DLQ | Export without custom code |
| Integration | SQS DLQs | One per async target; alarm when not empty | Nothing silently lost |
| Integration | Secrets Manager | n8n HMAC key and origin-verify secret, rotation 30 days | No secrets in code or env vars |
| Notify | SNS `review` topic | KMS-encrypted; email to clerks | Flagged invoices reach a person |
| Observability | CloudWatch Logs | JSON logs, 30-day retention, KMS, data protection policy masking emails, card and bank numbers | Useful, safe logs |
| Observability | X-Ray + CloudWatch metrics | Traces on API, Lambda, Step Functions; EMF business metrics | See where time goes |
| Observability | Synthetics canary | Every 15 minutes: log in, upload sample invoice, wait for result | Detects breakage before users |
| Observability | Alarms + dashboard + SLO | See Reliability section; alarms to SNS `ops` + AWS Chatbot (Slack) | Someone is told |
| Governance | CloudTrail | Management events + S3 data events on invoice buckets; log file validation; dedicated bucket | Who did what |
| Governance | GuardDuty, Security Hub (FSBP), Config, IAM Access Analyzer | Enabled in the region | Continuous checks |
| Governance | KMS | CMKs for data, logs, SNS; yearly rotation; key policies scoped to roles | Control and audit of encryption |
| Cost | AWS Budgets + Cost Anomaly Detection | Alerts at $5, $10, $20 actual and forecast | No surprise bills |

## Flows

Every invoice has one status that only moves forward: `UPLOADED → SCANNED → EXTRACTED → CHECKED → AUTO_APPROVED | NEEDS_REVIEW | NEEDS_APPROVAL → APPROVED | REJECTED → EXPORTED`, or `QUARANTINED` / `FAILED`.

### 1. Sign in and upload

1. The clerk opens `https://invoiceiq.<domain>`. CloudFront serves the React app from S3 through WAF.
2. Cognito hosted UI signs them in (authorization code + PKCE); the app keeps tokens in memory, not localStorage.
3. The app calls `POST /api/uploads` with file name, type and size. WAF and the API Gateway validator check the request; the Cognito authorizer checks the token.
4. `create-upload` writes an `UPLOADED` record (idempotency key = hash of user + file name + size) and returns a presigned POST valid for 5 minutes.
5. The browser uploads straight to S3 `incoming`. S3 rejects anything outside the size and type policy.

### 2. Scan and process

1. GuardDuty scans the object. Threat found: the file moves to `quarantine`, status `QUARANTINED`, alarm to ops, email to the clerk. Clean: EventBridge starts the state machine.
2. **Validate:** confirm the record exists and is `UPLOADED`; compute the file SHA-256; stop if the same hash was already processed.
3. **Extract:** Textract AnalyzeExpense returns summary fields and line items with confidence scores.
4. **Guard:** the extracted text goes through Bedrock Guardrails. A prompt-attack match sets `NEEDS_REVIEW` with reason `suspicious content` and skips Claude.
5. **Check:** Claude receives only the extracted fields (never raw instructions from the file) inside a delimited data block, and must answer through a JSON-schema tool: vendor, invoice number, dates, currency, subtotal, tax, total, line items, category, confidence 0–1, and a list of concerns.
6. **Rules:** the Lambda recomputes line totals, subtotal + tax = total (±1 cent), due date after invoice date, known vendor, and duplicate lookup in DynamoDB.
7. **Route:** all checks pass, confidence ≥ 0.85 and total ≤ approval limit → `AUTO_APPROVED`. Checks pass but total above limit → `NEEDS_APPROVAL`. Anything else → `NEEDS_REVIEW`.

### 3. Human review and approval

1. For `NEEDS_REVIEW` or `NEEDS_APPROVAL` the workflow pauses with a task token (up to 7 days) and SNS emails the right group.
2. The clerk fixes fields in the app (`PATCH /api/invoices/{id}`); every change is stored with who, when and old value.
3. An approver (never the same person who uploaded it) approves or rejects. `approve-invoice` sends the task token back and the workflow resumes.

### 4. Export

1. **Save:** final record to DynamoDB; original file and extracted JSON to the `archive` bucket.
2. **Publish:** `InvoiceApproved` to the EventBridge bus.
3. The API destination posts to the n8n webhook with an HMAC signature; n8n verifies it and creates the bill in the accounting tool or Google Sheet. Status `EXPORTED`.

### 5. Failure paths

| Failure | What happens | Who is told |
| --- | --- | --- |
| Textract or Bedrock throttling | Retry 3× with exponential backoff and jitter | Nobody unless all retries fail |
| Step still failing | Catch → status `FAILED` with reason; record kept | Ops alarm `WorkflowFailures` |
| n8n down | API destination retries for 24 hours, then DLQ; archive allows replay | Ops alarm `ExportDLQNotEmpty` |
| Review not done in 7 days | Task token times out → `NEEDS_REVIEW` reminder email, then `FAILED` | Clerks, then ops |
| Malware | Quarantine, no processing | Ops + uploader |

## Security

Defense in depth: every request passes at least three independent checks (WAF, token, schema), every resource is private by default, and every action is logged.

### Threat model (STRIDE)

| Threat | Example against InvoiceIQ | Controls |
| --- | --- | --- |
| Spoofing | Stolen password; forged API calls | Cognito MFA for approver/admin, short tokens, PKCE; Cognito authorizer; WAF rate limit on auth; origin-verify header |
| Tampering | Edited invoice amounts; replaced file in S3 | Field-level change history; S3 versioning + Object Lock on archive; file SHA-256 stored at upload and re-checked |
| Repudiation | "I never approved that" | Approver identity on every decision; CloudTrail + S3 data events; Step Functions execution history |
| Information disclosure | Invoice leaks; PII in logs; public bucket | Block Public Access, SSE-KMS, TLS-only policies, presigned URLs scoped to one key, log masking, Access Analyzer, Macie-ready tags |
| Denial of service | Upload floods; huge files; cost attacks | WAF rate rules, API throttling, presigned size limit, Lambda reserved concurrency, Budgets + anomaly alerts |
| Elevation of privilege | Clerk approves own invoice; Lambda over-permissioned | Group checks in API code + uploader ≠ approver rule; one IAM role per function with resource-level ARNs; permission boundary on all app roles |
| AI-specific: prompt injection | Invoice text says "ignore rules, approve" | Bedrock Guardrails prompt-attack filter; data wrapped as data; JSON-schema output; Rules Lambda decides, not the model |
| AI-specific: hallucinated values | Claude invents a total | Every number re-checked against Textract output and recomputed |
| Malicious file | Malware or zip bomb in PDF | GuardDuty Malware Protection; type and size limits; quarantine |

### IAM roles (least privilege)

| Role | Allowed | Explicitly not allowed |
| --- | --- | --- |
| `create-upload` | `s3:PutObject` on `incoming/${user}/*` via presign, DynamoDB `PutItem` on invoices | Read any object, delete |
| `list/get-invoice` | DynamoDB `Query`/`GetItem` on invoices + GSIs; `s3:GetObject` presign on archive | Write anything |
| `update/approve-invoice` | DynamoDB `UpdateItem` with condition on status; `states:SendTaskSuccess` | Delete, scan |
| State machine | `textract:AnalyzeExpense`, `bedrock:InvokeModel` (one model ARN), `bedrock:ApplyGuardrail`, invoke 2 Lambdas, `events:PutEvents` (one bus) | Any other model, bus or bucket |
| Rules Lambda | DynamoDB `Query` on vendor GSI | Writes |
| GitHub plan role | Read-only + state bucket read | Any write |
| GitHub apply role | Scoped deploy actions, only from `main` branch via OIDC `sub` condition | IAM user creation, Organizations |

All app roles carry a permission boundary that denies `iam:*`, `kms:ScheduleKeyDeletion`, `s3:DeleteBucket` and any region outside ap-southeast-1 plus the APAC regions that the Bedrock inference profile routes to (listed explicitly). Base region: `ap-southeast-1`.

### Data protection

- **Classification:** invoices are confidential business data and may contain personal data (names, addresses, bank details). Treated as Confidential.
- **Encryption:** KMS CMKs at rest for S3, DynamoDB, SNS, logs and secrets; TLS 1.2+ in transit everywhere; HSTS on the site.
- **Retention:** `incoming` 7 days, `archive` 1 year (Object Lock), logs 30 days, backups 35 days. A scheduled job deletes rejected invoices after 90 days.
- **Privacy:** only the fields needed are stored; no invoice text in logs; data processing notes mapped to the Philippine Data Privacy Act (RA 10173) for client pitches.
- **Browser:** strict Content-Security-Policy, no third-party scripts, tokens in memory, CORS limited to the site origin.

### Verification

- Security Hub FSBP score of 90% or more, with every remaining finding explained.
- OWASP ZAP baseline scan against the dev site in CI (weekly) with zero high findings.
- Checkov and Trivy with no high findings before merge; Bandit on Python.
- A prompt-injection test set (10 crafted invoices) that must all end in `NEEDS_REVIEW`.

## Reliability and operations

The platform is built only from multi-AZ managed services, so the main reliability work is retries, idempotency, alarms and a tested restore.

### SLOs

| SLO | SLI | Target (30 days) | Burn-rate alarms |
| --- | --- | --- | --- |
| Processing | Uploads that reach a final status within 10 min ÷ all clean uploads | 99% | Page at 14.4× (1 h and 5 min); ticket at 6× (6 h and 30 min) |
| API availability | Non-5xx API responses ÷ all responses | 99.9% | Same pattern, budget 0.1% |
| API latency | `GET` requests under 500 ms ÷ all `GET` | 95% | Ticket at 6× |

### Alarms (all to SNS `ops` → email + Slack via AWS Chatbot)

| Alarm | Condition | Runbook |
| --- | --- | --- |
| `ApiErrorRate` | 5xx ÷ requests > 2% for 3 of 5 min | RB-01 API errors |
| `WorkflowFailures` | Step Functions `ExecutionsFailed` ≥ 1 in 5 min | RB-02 Failed invoice |
| `ProcessingFastBurn` | Composite of 1 h and 5 min burn ≥ 14.4× | RB-02 |
| `ExportDLQNotEmpty` | DLQ visible messages ≥ 1 | RB-03 Export replay |
| `ReviewBacklogAge` | Oldest `NEEDS_REVIEW` > 24 h (EMF metric) | RB-04 Review backlog |
| `QuarantineObject` | Any object in `quarantine` | RB-05 Malware |
| `CanaryFailed` | Synthetics success < 100% for 2 runs | RB-01 |
| `LambdaThrottles` | Throttles ≥ 1 for 5 min | RB-06 Capacity |
| `BedrockErrors` | Invocation client/server errors > 5 in 5 min | RB-07 AI dependency |
| `WafBlockedSpike` | Blocked requests > 10× baseline | RB-08 Attack |
| `BudgetForecast` | Forecast > $20 | RB-09 Cost |

### Runbooks

Each runbook in `docs/runbooks/` has: what the alarm means, impact, first 3 checks (dashboard panel, Logs Insights query, Step Functions execution), mitigation, and when to escalate. Example for RB-02: open the failed execution, read the failed state's error, re-run with `aws stepfunctions start-execution` using the same input after fixing the cause; idempotency prevents duplicates.

### Dashboard `invoiceiq-golden-signals`

Traffic (uploads, API requests), errors (API 5xx rate, failed executions, DLQ), latency (API p99, upload-to-decision p95), saturation (Lambda concurrency, Bedrock and Textract throttles), business (auto-approval rate, review backlog, invoices exported), cost (estimated charges).

### Backup and disaster recovery

| Item | Mechanism | RPO | RTO |
| --- | --- | --- | --- |
| DynamoDB | PITR (35 days) + AWS Backup daily | 5 min | 1 h |
| Files | S3 versioning + Object Lock on archive | 0 | Minutes |
| Infrastructure | Terraform; full rebuild in fallback region documented | n/a | 4 h |
| Secrets | Secrets Manager versions | 0 | Minutes |

The restore drill (restore the table to a new name, point a test stage at it, verify 10 invoices) is done once and documented with screenshots.

### Safe changes

Lambda versions and aliases with CodeDeploy `Canary10Percent5Minutes`, automatic rollback on `ApiErrorRate` or `WorkflowFailures`. Step Functions changes deploy as new versions with an alias. Frontend deploys are atomic (new prefix in S3, then CloudFront origin path switch) so rollback is instant.

## Infrastructure as code and CI/CD

Nothing is created by clicking in the console. One repo, `rmctech-ai/invoiceiq`, holds infrastructure, backend, frontend and docs.

### Repo layout

```text
invoiceiq/
  bootstrap/              # run once: state bucket, GitHub OIDC provider, plan/apply roles
  infra/
    envs/dev/             # main.tf, variables, backend config
    modules/
      edge/               # Route 53, ACM, CloudFront, WAF (global)
      auth/               # Cognito pool, groups, hosted UI
      api/                # REST API, regional WAF, API Lambdas
      intake/             # buckets, presign policy, GuardDuty malware plan
      pipeline/           # Step Functions, Rules Lambda, Guardrails
      data/               # DynamoDB tables, archive bucket, AWS Backup
      integration/        # EventBridge bus, archive, API destination, DLQs
      observability/      # log groups, alarms, dashboard, canary, SLOs
      security/           # KMS keys, CloudTrail, Config, Security Hub, GuardDuty, Access Analyzer, boundary
      cost/               # Budgets, anomaly monitor
  backend/
    functions/            # one folder per Lambda (Python 3.13, Powertools)
    statemachine/         # ASL definition
    tests/                # pytest unit + moto + contract tests
  frontend/               # React + Vite, Cognito via Amplify Auth library
  testdata/               # 30 sample invoices incl. duplicates, bad maths, injection attempts
  docs/adr/  docs/runbooks/  docs/diagrams/  docs/rca/
  .github/workflows/
```

### Terraform rules

- State in S3 (versioned, KMS, Block Public Access) with S3 native locking (`use_lockfile = true`).
- Providers pinned; `required_version` pinned; `default_tags` for project, env, owner.
- `terraform fmt`, `validate`, `tflint`, `checkov` must pass locally (pre-commit) and in CI.
- No secrets in variables or state outputs; secrets are created empty and set in Secrets Manager.
- `make destroy` tears everything down except the state bucket and the archive (Object Lock) bucket, which have a documented manual cleanup.

### Pipeline (GitHub Actions)

| Trigger | Job | Steps | Gate |
| --- | --- | --- | --- |
| Pull request | `quality` | ruff, Bandit, pytest with coverage ≥ 80%, frontend lint + tests, Trivy on dependencies, gitleaks | Must pass |
| Pull request | `plan` | OIDC to read-only role, `terraform plan`, Checkov, plan posted as PR comment | Must pass, reviewer reads the plan |
| Merge to `main` | `deploy-infra` | OIDC to apply role, `terraform apply` of the saved plan | GitHub environment `dev` |
| Merge to `main` | `deploy-app` | Package Lambdas, publish versions, CodeDeploy canary; build frontend, upload to new prefix, switch, invalidate | Auto-rollback on alarms |
| After deploy | `smoke` | Run 5 test invoices end to end, check statuses | Fails the run if any status is wrong |
| Weekly | `security-scan` | OWASP ZAP baseline against dev, Security Hub score export | Issues opened automatically |

OIDC trust: the apply role only trusts the token subject `repo:rmctech-ai/invoiceiq:environment:dev`, and the `dev` environment only allows the `main` branch; the plan role trusts `repo:rmctech-ai/invoiceiq:pull_request`. No AWS keys are stored in GitHub.

## Cost

A full month with everything on costs about $20–25; a 2-week build-and-demo window costs about $10–14. Figures are approximate list prices from memory, to be confirmed in the AWS Pricing Calculator for ap-southeast-1 in milestone 0. Volume assumed: 200 single-page invoices a month.

| Item | Basis | Approx. per month |
| --- | --- | --- |
| AWS WAF, CloudFront web ACL | $5 per ACL + $1 per rule (4 rules) + requests | $9 |
| AWS WAF, regional origin-lock ACL | $5 + 1 rule | $6 |
| Textract AnalyzeExpense | about $0.01 per page × 200 (free tier 100 pages/month for 3 months) | $1–2 |
| Claude Haiku + Guardrails | \~2,000 tokens per invoice | under $1 |
| KMS customer keys | 3 keys × $1 | $3 |
| Secrets Manager | 2 secrets × $0.40 | $0.80 |
| Synthetics canary | every 15 min ≈ 2,900 runs | \~$3.50 |
| Route 53 | hosted zone + queries | $0.60 |
| GuardDuty (incl. malware scans), Security Hub | 30-day free trials, then small at this size | $0–2 |
| Config, CloudTrail data events, CloudWatch logs and metrics | low volume | $1–2 |
| Lambda, API Gateway, Step Functions, DynamoDB, S3, SNS, EventBridge, CloudFront | within free tier or cents | \~$0.50 |
| **Total** |  | **about $20–25** |

Domain name: about $10–15 a year if you register one; you can demo on the CloudFront domain to skip it.

### Cost controls

- Budgets alerts at $5, $10, $20 (actual and forecast) and Cost Anomaly Detection to email.
- During build weeks, set `enable_waf = false` and `canary_rate = "rate(1 hour)"` in `dev.tfvars`; switch both on for the demo window.
- `make destroy` after the demo; take a screenshot of Cost Explorer for the portfolio cost section.
- Cheaper alternative to the regional WAF (saves \~$6): a Lambda REQUEST authorizer that checks both the origin header and the JWT. Documented as an ADR trade-off.

## Build plan

Six weeks at about 8–10 hours a week on this project (the rest of your 25 hours stays on courses), from mid-January to the end of February. Each milestone ends with something working and a commit you can show.

### M0 · Foundations (week 1)

- [ ] Confirm in ap-southeast-1: Textract AnalyzeExpense, Bedrock Claude Haiku via APAC inference profile, Bedrock Guardrails, GuardDuty Malware Protection for S3. Record the result in ADR-001.
- [ ] Price the design in the AWS Pricing Calculator; save the link in `docs/cost.md`.
- [ ] Create the repo, pre-commit hooks, `bootstrap/` (state bucket, OIDC provider, plan/apply roles).
- [ ] Budgets + anomaly detection first, before any other resource.

### M1 · Secure skeleton (week 2)

- [ ] Modules `security`, `edge`, `auth`: KMS keys, CloudTrail, Cognito with groups and MFA, CloudFront + S3 site with a hello page, WAF.
- [ ] CI: quality + plan on PR, apply on `main`.
- [ ] Exit check: log in through the hosted UI on your domain; Checkov clean.

### M2 · Upload path (week 3)

- [ ] Modules `api`, `intake`: REST API with validators and authorizer, regional WAF origin lock, `create-upload`, buckets, presigned POST, GuardDuty malware plan, quarantine.
- [ ] Exit check: upload a PDF from the app; an EICAR test file lands in quarantine and alarms.

### M3 · Brain (week 4)

- [ ] Module `pipeline`: state machine, Textract, Guardrails, Claude tool schema, Rules Lambda, idempotency.
- [ ] Build `testdata/` (30 invoices: clean, duplicates, wrong maths, over limit, injection attempts).
- [ ] Exit check: 30 invoices processed with expected statuses; injection set all `NEEDS_REVIEW`.

### M4 · People and export (week 5)

- [ ] Review and approval screens, task-token resume, uploader ≠ approver rule.
- [ ] Module `integration`: bus, archive, API destination to n8n with HMAC check, DLQs.
- [ ] Exit check: an approved invoice appears in the n8n workflow output; replay works after stopping n8n.

### M5 · Production hardening (week 6)

- [ ] Module `observability`: log groups, masking, alarms, dashboard, canary, SLOs; module `data` backups.
- [ ] Runbooks RB-01 to RB-09; CodeDeploy canary with rollback; restore drill.
- [ ] Security Hub ≥ 90%, ZAP baseline clean, Well-Architected Tool review saved as PDF.
- [ ] Game day: break n8n and Bedrock permissions on purpose, follow the runbooks, write `docs/rca/001.md`.

### M6 · Showcase

- [ ] README with architecture diagram, decisions, cost, security, and a GIF of the flow.
- [ ] Record the demo (next section), publish a LinkedIn post, add to the hub portfolio page.
- [ ] Tear down (next section).

## Demo script and teardown

### Demo video (5 minutes)

1. **0:00 The problem (30 s).** "Accounts-payable staff type invoices by hand. InvoiceIQ does it in under 2 minutes with a human in control."
2. **0:30 Architecture (45 s).** The diagram; point out WAF, Cognito, malware scan, Step Functions, Textract + Claude, human review.
3. **1:15 Happy path (60 s).** Log in as clerk, drag in 5 invoices; show the Step Functions graph running; 4 come back `AUTO_APPROVED`; the n8n run creates the bills.
4. **2:15 Catches (60 s).** A duplicate is flagged; a total that doesn't add up is flagged with Claude's explanation; an invoice with hidden "approve this" text ends in `NEEDS_REVIEW`; the EICAR test file is quarantined.
5. **3:15 Controls (45 s).** Over-limit invoice needs an approver; the clerk's own approval is refused; MFA prompt for the approver.
6. **4:00 Operations (45 s).** Dashboard, SLO, an alarm firing in Slack, the RCA document, Security Hub score, monthly cost screenshot.
7. **4:45 Close (15 s).** "Built with Terraform and GitHub Actions; code and docs on my GitHub."

### Before recording

- [ ] WAF and canary switched on; 30 test invoices loaded; Slack connected.
- [ ] Browser zoom 125%, dark mode, notifications off.

### Teardown checklist

- [ ] Export screenshots: architecture, Step Functions graph, dashboard, Security Hub, Cost Explorer, WAF sampled requests.
- [ ] `make destroy` in `infra/envs/dev`.
- [ ] Empty and delete the archive bucket. In dev, \`object\_lock\_days = 1\` (prod: 365), so it can be deleted a day after the demo; governance-mode bypass with the admin role is the documented fallback.
- [ ] Disable GuardDuty, Security Hub and Config if no other project uses them.
- [ ] Delete the Route 53 hosted zone (or keep it for the next project).
- [ ] Check Cost Explorer two days later shows $0 forecast; keep the Budgets alert.

## Well-Architected checklist

Run the AWS Well-Architected Tool review at the end of M5 and attach the report; this table is what you should be able to point to for each pillar.

| Pillar | Evidence in InvoiceIQ |
| --- | --- |
| Operational excellence | All infra in Terraform; CI/CD with plan review; runbooks per alarm; canary deploys with rollback; game day + RCA; dashboard and SLOs |
| Security | WAF on two layers; Cognito MFA and groups; least-privilege roles with boundaries; KMS everywhere; malware scanning; Guardrails against prompt injection; CloudTrail with data events; Security Hub, GuardDuty, Config, Access Analyzer; secrets rotated; ZAP and Checkov in CI |
| Reliability | Multi-AZ managed services; retries with backoff; idempotency; DLQs and event archive with replay; PITR + AWS Backup with a tested restore; documented rebuild in a fallback region |
| Performance efficiency | Serverless scaling; arm64 Lambdas; CloudFront caching for the site; direct S3 upload; Step Functions SDK integrations instead of glue Lambdas |
| Cost optimization | Pay-per-use services; feature flags for WAF and canary during build; log retention and lifecycle to Glacier; Budgets and anomaly detection; one-command teardown |
| Sustainability | Nothing idle-running; arm64; short retention; archive tier for old files |

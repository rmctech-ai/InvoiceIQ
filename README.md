# 🧾 InvoiceIQ: AI Invoice Processing on AWS

**InvoiceIQ** reads supplier invoices with AI, checks them against business rules, routes anything risky to a person, and exports approved invoices to accounting through n8n. It is designed to be **Well-Architected and production-ready**: an edge firewall, logins with MFA, malware scanning, protection against prompt injection, human approval, retries and replay.

This repo has two parts:

1. **An interactive simulator** (live now). Push one invoice, or one attack, through the full design. Switch any security control off and see what slips through and what it costs in ₱.
2. **The real build** (Jan–Feb 2027, after my AWS Cloud Practitioner exam). Terraform, GitHub Actions with OIDC, a demo video, then teardown.

> Created by **Raul** ([@rmctech-ai](https://github.com/rmctech-ai)) · Freelance AI Automation Specialist on the path to Cloud Security.
> 🏠 Part of **[Raul's Cloud Learning Hub](https://rmctech-ai.github.io/)** · ▶ Live simulator: **https://rmctech-ai.github.io/InvoiceIQ/**
> The Explorer format is inspired by [Protocol Explorer](https://protocol-explorer-alpha.vercel.app/) by Dilum Sanjaya. The architecture, simulator engine and all scenarios are my own work.

![InvoiceIQ simulator](docs/screenshots/simulator.png)

---

## 📘 HOW IT WORKS

| | |
|---|---|
| **The simulator** | Open the **▶ SIMULATOR** tab. On the left, pick an invoice (clean, duplicate, bad maths, prompt injection, malware, over the limit, blurry photo, 2 GB file), who is acting (clerk, attacker, stolen password, bot) and the entry point. Switch any of the **13 controls** on or off, and add failures (n8n down, Bedrock throttling). Press **RUN**: every hop shows which AWS service handled it, which control fired, and the money paid or lost. |
| **The scenarios** | 10 lessons, each a story: the happy path, a duplicate, the AI confidently wrong, a blurry photo, prompt injection, an infected PDF, approval limits and segregation of duties, floods and the side door, a stolen password, and dependency outages. Every lesson has an animated diagram, 5 steps, a quiz, real AWS CLI commands and a **challenge** (fix the controls so the attack fails). |
| **Course tip** | In each challenge, turn controls off **one at a time** to find the point where money leaves the company. That is how you explain defense in depth in an interview. |
| **Then build it for real** | Follow the build plan below. Every control in the simulator maps to a real resource in the Terraform. |

Everything runs in your browser. Nothing touches a real AWS account.

---

## 🏗️ Architecture

```
Clerk ─▶ CloudFront + WAF ─▶ API Gateway (REST) + Cognito ─▶ create-upload Lambda ─▶ presigned POST
                     │                (regional WAF origin lock)                         │
                     └── React app from private S3 (OAC)                                 ▼
                                                                   S3 incoming (KMS) ─▶ GuardDuty malware scan
                                                                                          │ clean
                                                                                          ▼
   n8n ◀─ API destination (HMAC) ◀─ EventBridge ◀─ Step Functions: Validate → Extract (Textract)
          retries → DLQ, archive/replay            → Guard (Bedrock Guardrails) → Check (Claude)
                                                   → Rules Lambda → Route → Review (task token) → Save → Publish
```

| Layer | Services | What it protects against |
|---|---|---|
| Edge | CloudFront, AWS WAF (managed rules, rate limits), ACM, regional WAF origin lock | Bots, floods, bad inputs, bypassing the front door |
| Identity | Cognito (code flow + PKCE, MFA for approvers/admins), IAM Identity Center for engineers | Account takeover, unauthenticated calls |
| Intake | Presigned POST (1 KB–10 MB, PDF/JPG/PNG), S3 + SSE-KMS, GuardDuty Malware Protection for S3, quarantine bucket | Giant files, malware |
| Workflow | Step Functions Standard, Lambda (least-privilege role per function), SQS DLQs | Lost or half-processed invoices |
| AI | Textract AnalyzeExpense, Bedrock Guardrails, Claude (strict JSON schema), Rules Lambda | Prompt injection, wrong totals, duplicates |
| Business | Confidence threshold 0.85, approval limit ₱100,000, segregation of duties, audit trail | Fraud, unchecked AI decisions |
| Data | DynamoDB (PITR, KMS), S3 archive with lifecycle, idempotency keys | Data loss, double processing |
| Integration | EventBridge bus, archive + replay, API destination to n8n with HMAC signatures | Downstream outages |
| Operations | CloudWatch dashboards and alarms, X-Ray, CloudTrail, AWS Budgets, runbooks | Silent failures, surprise bills |
| Delivery | Terraform, GitHub Actions with OIDC (no stored keys), tfsec/checkov, staged deploys | Configuration drift, leaked credentials |

**Region:** ap-southeast-1 (Singapore) · **Estimated cost:** about $20–25 a month running, or **$10–14** for a 2-week build and demo window, then `terraform destroy`.

## 🧪 Simulator controls → real resources

| Simulator control | Real AWS resource |
|---|---|
| AWS WAF on CloudFront | `aws_wafv2_web_acl` (scope CLOUDFRONT): Core rule set, Known bad inputs, IP reputation, rate rule on `/api/uploads` and `/auth` |
| Regional WAF origin lock | `aws_wafv2_web_acl` (scope REGIONAL) on the API stage, allowing only the `x-origin-verify` header from Secrets Manager |
| Cognito authorizer, MFA for approvers | `aws_cognito_user_pool` (MFA required for approver/admin groups) + API Gateway Cognito authorizer |
| Presigned POST limits | `create-upload` Lambda with `content-length-range` and `Content-Type` conditions |
| GuardDuty malware scan | `aws_guardduty_malware_protection_plan` on the incoming bucket + EventBridge rule on the scan result |
| Bedrock Guardrails | `aws_bedrock_guardrail` with the PROMPT_ATTACK filter, applied before Claude |
| Rules Lambda | Recomputes subtotal + VAT and queries the DynamoDB `by-vendor` index for duplicates |
| Confidence, limit, segregation of duties | Choice states in Step Functions + the `approve-invoice` Lambda (approver ≠ uploader) |
| Retries, DLQ + archive | Step Functions `Retry` with backoff and jitter; EventBridge API destination with DLQ; event archive for replay |

## 🗺️ Build plan (after the CCP exam on Dec 15, 2026)

| Milestone | Deliverable |
|---|---|
| M0 | AWS account hardening, budgets, Terraform state, GitHub OIDC role |
| M1 | Edge + identity: CloudFront, WAF, Cognito, API Gateway |
| M2 | Intake: presigned uploads, KMS, GuardDuty malware scan, quarantine |
| M3 | Workflow + AI: Step Functions, Textract, Guardrails, Claude, Rules Lambda |
| M4 | Human review UI, approvals, DynamoDB, audit trail |
| M5 | EventBridge → n8n with HMAC, DLQ, archive/replay, dashboards and alarms |
| M6 | Load and attack tests (mirroring the simulator scenarios), demo video, write-up, teardown |

> 📄 The full design document (requirements, Well-Architected review, threat model, cost breakdown) lives in my Claude doc. To keep a copy here, export it as Markdown and save it as `docs/DESIGN.md`.

## 🛠️ Run locally

```bash
git clone https://github.com/rmctech-ai/InvoiceIQ.git && cd InvoiceIQ
python3 -m http.server 8000            # open http://localhost:8000
node tools/validate.js js/lessons      # lesson data checks
node tools/check-sim.js                # every challenge: starter fails, solution passes
node tools/build-cheatsheet.js         # regenerates CHEATSHEET.md
```

Files: `js/sim.js` is the InvoiceIQ engine (amounts in ₱), `js/lab.js` is the shared simulator UI, and `js/lessons/` holds the scenarios.

## License

MIT © 2026 Raul (rmctech-ai)

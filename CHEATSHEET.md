# InvoiceIQ Cheat Sheet

_Auto-generated from the InvoiceIQ Simulator lessons. One master memory hook + the key commands per lesson._

## 01 · The Happy Path

> ★ "Edge → identity → intake → AI → rules → route → export."

| Command | What it does |
|---|---|
| `CloudFront + WAF + Cognito` | front door |
| `POST /api/uploads → presigned POST` | upload link |
| `GuardDuty scan → EventBridge → Step Functions` | start |
| `Textract → Guardrails → Claude → Rules` | read and check |
| `EventBridge → API destination → n8n` | export |

**Memory hooks:**

- **Sign in through the front door**: HTTPS + WAF + Cognito before anything else.
- **Ask for an upload link**: The file never passes through your API.
- **Upload and scan**: Only clean files start the workflow.
- **Read and check**: AI reads; rules decide money.
- **Route and export**: AUTO_APPROVED → EXPORTED in under 2 minutes.

## 02 · The Duplicate Invoice

> ★ "Same vendor + number + amount = duplicate, whatever the file."

| Command | What it does |
|---|---|
| `vendor + invoiceNo + amount` | duplicate key |
| `DynamoDB GSI by-vendor` | history lookup |
| `NEEDS_REVIEW → reject` | human confirms |

**Memory hooks:**

- **A second copy arrives**: Different file ≠ different invoice.
- **The AI reads it perfectly**: Correct document, wrong action.
- **The Rules Lambda checks history**: Query the ledger, not the document.
- **A person confirms**: Flag, don't guess.
- **Turn the rule off and see the cost**: Every control has a price when it is missing.

## 03 · When the AI Is Confidently Wrong

> ★ "Never let the model do the arithmetic you can do in code."

| Command | What it does |
|---|---|
| `sum(lines) + tax == total ± 0.01` | reconcile |
| `flag with the exact difference` | actionable review |
| `field-level audit trail` | who changed what |

**Memory hooks:**

- **A subtle error**: High confidence ≠ correct.
- **Claude smooths it over**: Valid JSON can still be wrong.
- **Rules recompute**: Recompute, compare, flag.
- **A person fixes it**: Every edit is audited.
- **What it would have cost**: Price the control with the loss it prevents.

## 04 · The Blurry Photo

> ★ "Low confidence → human. High confidence → still checked."

| Command | What it does |
|---|---|
| `confidence < 0.85 → NEEDS_REVIEW` | threshold |
| `auto-approval rate, correction rate` | tune it |

**Memory hooks:**

- **A poor scan**: Valid ≠ readable.
- **Textract scores it**: Every field has a confidence.
- **The threshold routes it**: Thresholds turn AI uncertainty into workflow.
- **A person confirms**: People handle the hard 10%.
- **Tune the threshold**: Measure, then tune.

## 05 · Prompt Injection in a PDF

> ★ "Documents are data, never instructions. Stack independent defenses."

| Command | What it does |
|---|---|
| `ApplyGuardrail (PROMPT_ATTACK)` | screen input |
| `data in delimited blocks, never instructions` | prompt design |
| `recompute from Textract` | cross-check |
| `limit + segregation of duties` | business layer |

**Memory hooks:**

- **The attack**: Untrusted input reaches the model.
- **Layer 1: Guardrails**: Screen untrusted text before the model.
- **Layer 2: Rules Lambda**: Cross-check model output against source data.
- **Layers 3 and 4: limits and people**: Business controls are security controls.
- **Find the breaking point**: One failure should never equal one breach.

## 06 · The Infected Attachment

> ★ "Scan before anyone or anything opens it."

| Command | What it does |
|---|---|
| `GuardDuty Malware Protection for S3` | scan uploads |
| `quarantine bucket, no app read` | isolate |
| `EventBridge on scan result` | start or stop |

**Memory hooks:**

- **The upload looks normal**: Shape checks ≠ content checks.
- **GuardDuty scans the object**: Every new object, every time.
- **Quarantine**: Isolate, keep evidence, tell people.
- **Nothing downstream ran**: Stop it at the earliest hop.
- **Scanner off: what happens**: Late detection is expensive detection.

## 07 · Approval Limits and Segregation of Duties

> ★ "Above the limit, two different people."

| Command | What it does |
|---|---|
| `total > limit → NEEDS_APPROVAL` | route |
| `approver.sub != uploader.sub` | SoD |
| `waitForTaskToken` | pause for humans |

**Memory hooks:**

- **Above the limit**: Size of risk decides the path.
- **The uploader tries to approve**: Uploader ≠ approver, enforced in code.
- **A real approver**: Approval is identity-bound and logged.
- **Evidence for auditors**: If it is not logged, it did not happen.
- **Remove the controls**: Fraud needs one missing control.

## 08 · Floods, Giant Files and the Side Door

> ★ "Limit rate, limit size, and close the side door."

| Command | What it does |
|---|---|
| `WAF rate-based rule` | floods |
| `content-length-range` | size |
| `x-origin-verify + regional WAF` | origin lock |

**Memory hooks:**

- **The upload flood**: Floods attack your bill, not just uptime.
- **WAF rate-based rule**: Rate rules at the edge.
- **The giant file**: Let S3 enforce limits.
- **The side door**: Every entry point needs a guard.
- **Origin lock**: Trust only your own front door.

## 09 · The Stolen Approver Password

> ★ "Passwords leak. MFA makes a leak survivable."

| Command | What it does |
|---|---|
| `Cognito MFA (TOTP) required` | approver, admin |
| `WAF rate limit on /auth` | slow stuffing |
| `Identity Center + MFA` | engineers |

**Memory hooks:**

- **Credential stuffing**: Reused passwords are shared secrets.
- **WAF slows guessing**: Rate limits reduce, MFA prevents.
- **Cognito asks for MFA**: Something you know + something you have.
- **Without MFA**: Privileged roles always need MFA.
- **Detect and respond**: Log it, alert it, reset it.

## 10 · When Dependencies Fail

> ★ "Retry the transient, park the persistent, replay after recovery."

| Command | What it does |
|---|---|
| `Retry: 3 attempts, backoff ×2, jitter` | transient errors |
| `API destination → DLQ` | park failures |
| `ExportDLQNotEmpty → runbook` | tell someone |
| `aws events start-replay` | recover |

**Memory hooks:**

- **Throttling**: Transient errors need retries.
- **Retry with backoff + jitter**: Backoff + jitter, bounded attempts.
- **n8n is down**: Know what happens after retries run out.
- **DLQ and alarm**: Nothing is lost silently.
- **Replay after recovery**: Replay + idempotency = exactly-once effect.


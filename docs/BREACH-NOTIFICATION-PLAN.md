# Breach Notification Plan — Delivery Ticket OS

One-page response plan for a suspected or confirmed breach of unsecured PHI
in this system, per the HIPAA Breach Notification Rule (45 CFR §§164.400–414).

**Status: template.** The role below marked `[NEEDS NAME]` is meant to stay
that way in this template — it's a placeholder for whoever actually owns
HIPAA compliance at a real deployment, not a person to fill in here.

---

## 1. What counts as a breach

Unauthorized **acquisition, access, use, or disclosure** of unsecured PHI
that compromises its security or privacy — unless a 4-factor risk
assessment (below) shows a low probability the PHI was compromised.

**Note on current exposure:** as shipped, this system holds only
**synthetic seed data**, not real PHI. This plan becomes operationally live
the day real patient data first enters the system — review it again at
that point, not just once.

## 2. Immediate response (first 24 hours after discovery)

1. **Contain.** Depending on the incident: rotate the exposed credential
   (Supabase `SERVICE_ROLE_KEY`/`ANON_KEY`/`POSTGRES_PASSWORD`, an AWS IAM
   key, a compromised user's password), revoke active sessions, or take the
   affected service offline. Don't destroy evidence (logs, the affected
   row/table state) while containing — copy before you wipe.
2. **Assess scope**, using:
   - `CloudTrail` (a dedicated trail + encrypted, versioned S3 bucket) for
     AWS-account-level activity.
   - `CloudWatch Logs` (see `infra/aws/README.md` for the log group name
     and retention) for database-level activity — the `pgaudit` extension
     logs every read/write/DDL/role-change against Postgres, so "who
     touched what row, when" is answerable from this log group.
3. **Document as you go**: timestamps, who was notified internally, what
   containment actions were taken and when. This record is what the risk
   assessment and any regulator inquiry will draw from.

## 3. Four-factor risk assessment

Before deciding notification is required, assess:

1. **Nature and extent of the PHI involved** — what fields, how many
   patients, how sensitive (e.g. diagnosis codes are more sensitive than a
   name+address alone).
2. **Who accessed/received it** — an internal employee who shouldn't have
   seen a record is a different risk profile than an external,
   unauthenticated party.
3. **Was the PHI actually viewed or acquired**, or only theoretically
   exposed (e.g. a misconfigured permission that logs show was never
   actually queried by anyone unauthorized)?
4. **Extent the risk has been mitigated** (e.g. the recipient is bound by
   confidentiality obligations and confirmed destruction, or the exposure
   window was seconds before containment).

If the assessment concludes low probability of compromise, document the
reasoning and the decision **not** to notify — that documentation itself is
required, not optional, even when the answer is "no breach."

## 4. Notification timeline (if the assessment concludes a breach occurred)

| Recipient | Deadline | Trigger |
|---|---|---|
| Affected individuals | Without unreasonable delay, **≤60 days** from discovery | Any breach |
| HHS Office for Civil Rights | Same ≤60-day deadline, **concurrent** with individual notice | Breach affects **≥500** individuals |
| HHS OCR | Within 60 days of the end of the calendar year | Breach affects **<500** individuals (annual log, not per-incident) |
| Prominent media in the affected state/jurisdiction | **≤60 days** from discovery | Breach affects **>500 residents of that state/jurisdiction** |
| Cloud provider (as your infrastructure Business Associate) | Per your BAA's own terms | If provider-side infrastructure is implicated — their notification obligations to you run separately per that BAA, not drafted here |

## 5. What the individual notification must contain

- A brief description of what happened, including discovery date and
  incident date (if known).
- What types of PHI were involved (e.g. name, DOB, diagnosis, insurance
  info — be specific, not "some data").
- Steps the individual should take to protect themselves.
- What the covered entity/business associate is doing to investigate,
  mitigate harm, and prevent recurrence.
- Contact info: phone number, email, or postal address for questions.

Delivered by first-class mail (or email if the individual agreed to
electronic notice in advance); substitute notice (website posting / media)
if contact info is insufficient for 10+ individuals.

## 6. Roles

| Role | Who | Responsibility |
|---|---|---|
| HIPAA Security/Privacy Officer | **`[NEEDS NAME]`** | Owns this plan, makes the risk-assessment call, coordinates the response |
| Cloud account owner | **`[NEEDS NAME]`** | Can act on infrastructure-side containment (rotate keys, lock down security groups, pause services) |
| Technical responder | Whoever holds SSH/cloud admin access at the time | Executes containment, pulls audit-log evidence |

## 7. After the immediate response

- Update this document with what was actually learned — a breach plan
  that's never revised after a real incident isn't a real plan.
- Revisit the technical control that failed (missing MFA, an over-broad
  IAM policy, a leaked key) as a concrete follow-up, not just "be more
  careful."

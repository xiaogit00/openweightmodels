# Hibernating production

> **What this document covers:** taking `openweightmodels.net` offline without
> losing data. It records what survives a teardown, why a plain
> `cdk destroy` is not enough, the exact order (RDS is `RETAIN` and the ALB has
> deletion protection), the restore drill you must run first, the cost after,
> and how to bring it back. Read the whole document before running anything.
>
> **Measured on 3 December 2026:** production was running at **~$13.8/day
> (≈ $415/month)** in `ap-southeast-1`; staging at ~$2.5/day (~$75/month).
> Hibernating production leaves roughly **$3–12/month**. See §4.

---

## 0. When this applies

Use this when production is invite-only or idle and the $400/month floor is not
buying anything: no meaningful traffic, no revenue, and no ability to defend it
yet. Hibernation is not a pause button:

- **RDS "stop" is not a pause.** A stopped instance restarts automatically after
  seven days, and its storage keeps billing. ElastiCache cannot be stopped at
  all. NAT gateways and the ALB bill hourly whether or not a task is running.
- Destroying the ECS services alone does not save much. The instance, cache,
  NAT gateways and load balancer are the floor.
- Hibernation means **snapshot the database, delete the resources, keep the
  domain and the code**. Relaunch is a deploy plus a restore.

If there are real users whose data must stay reachable, do not hibernate. Scale
down instead ([`docs/PRODUCTION.md`](PRODUCTION.md) §2) and fix the exposure
first.

---

## 1. What survives, what does not

| Resource | On `cdk destroy` | Action |
|---|---|---|
| Route 53 zone, domain registration | External to the stacks | Keep |
| SES **production access** (account-level) | Survives | Keep; no re-approval needed |
| SES identity + DKIM records | `DESTROY` | Recreated and re-verified on relaunch (minutes) |
| ACM certificate | `DESTROY` | Recreated with DNS validation on relaunch (minutes) |
| **RDS instance** | **`RETAIN` — the instance keeps running and billing** | Snapshot, then delete it manually |
| RDS database secret, auth secret, provider key | `DESTROY` (30-day recovery window) | Save the provider key, and the database password for the drill/fallback; names are reserved for 30 days |
| ECR repositories and images | `RETAIN` | Keep (~$0.50/month) for a fast relaunch |
| CloudWatch log groups | `RETAIN` | Keep; 90-day retention expires the contents |
| ALB access-log S3 bucket | `RETAIN` | Keep; lifecycle expires objects after 90 days |
| VPC, NAT gateways, ALB, ECS services, Redis | Deleted | — |
| GitHub OIDC deploy role (`OwmProdCi`) | Deleted with the stack | Recreate at relaunch |

Two consequences that trip people up:

1. **`cdk destroy OwmProdFoundation` does not delete the database.** With
   `RemovalPolicy.RETAIN`, CloudFormation removes it from the stack and leaves
   the instance running. You must delete it yourself, or the $80/month stays.
2. **The secrets disappear with the stack.** The stack restores the database
   with a new `owm-prod/database` secret (§2.4), but save the old password
   before teardown if you want the manual-copy fallback or another drill.

---

## 2. Before you hibernate

### 2.1 Triage the open abuse question

The ALB logs for 2 December show a single address (`191.124.248.9`) making 4,511
requests: 57 magic-link requests, 37 completed sign-ins, 51 comparisons created
and 72 500s. The 500s include probes at `/api/comparisons/secrets`, `/env`,
`/notauuid` and a Secrets Manager ARN. It also probed `/api/dev/magic-link`
(correctly 404) and was rate-limited 30 times.

Decide before teardown:

- If that was you or an invited tester, review what was created and keep or
  delete it deliberately.
- If it was not, treat it as an incident: rotate the allowlisted mailbox, review
  `auth_sessions`, and do not preserve unvetted content.

The 500s are real bugs, not just noise: a malformed comparison id and a
non-numeric SSE `after=` both reach Postgres as invalid `uuid`/`bigint`. Fix
them before relaunch (§6).

### 2.2 Announce and freeze

Tell invitees the site is going read-only, then offline, and when. If anyone
has content worth keeping, export it first.

Optional, if you want a quiet database for the logical checks: scale both
services to zero. The scalable target's minimum is still 2, so this is a
short-lived state; destroying `OwmProdApp` (§3.2) is what makes it stick.

```bash
aws ecs update-service --cluster owm-prod-cluster --service owm-prod-web --desired-count 0
aws ecs update-service --cluster owm-prod-cluster --service owm-prod-worker --desired-count 0
```

Check for work that will be lost. Redis is transient, so queued Jobs do not
survive; completed Responses do.

```sql
-- Connect with a one-off task (§2.3) or a psql session if you have one.
select status, count(*) from responses group by status order by 1;
```

If `queued`, `calling` or `streaming` rows remain, either wait for the worker to
settle them or mark them failed. Do not leave them looking live:

```sql
update responses
set status = 'failed', error = 'production hibernated', finished_at = now()
where status in ('queued', 'calling', 'streaming');
```

### 2.3 Snapshot, then prove the snapshot

Take a manual snapshot while the site is still up. It is taken at a single
point in time and includes the schema, the data and the master password hash.

```bash
export AWS_PROFILE=owm-prod AWS_REGION=ap-southeast-1
aws sts get-caller-identity --query Account --output text   # expect 656221740997
source prod.env

DB_ID=$(aws cloudformation describe-stacks --stack-name OwmProdFoundation \
  --query "Stacks[0].Outputs[?OutputKey=='DatabaseInstanceIdentifier'].OutputValue" \
  --output text)
SNAP="owm-prod-hibernate-$(date -u +%Y%m%dT%H%M%SZ)"

aws rds create-db-snapshot \
  --db-instance-identifier "$DB_ID" \
  --db-snapshot-identifier "$SNAP"
aws rds wait db-snapshot-completed --db-snapshot-identifier "$SNAP"
echo "$SNAP"
```

**Restore drill.** A snapshot you have not restored is a hope, not a backup. Run
this now, while the source instance and its secret still exist. It takes about
15 minutes.

```bash
DB_SG=$(aws rds describe-db-instances --db-instance-identifier "$DB_ID" \
  --query 'DBInstances[0].VpcSecurityGroups[0].VpcSecurityGroupId' --output text)
SUBNET_GROUP=$(aws rds describe-db-instances --db-instance-identifier "$DB_ID" \
  --query 'DBInstances[0].DBSubnetGroup.DBSubnetGroupName' --output text)

aws rds restore-db-instance-from-db-snapshot \
  --db-instance-identifier owm-prod-drill \
  --db-snapshot-identifier "$SNAP" \
  --db-instance-class db.t4g.micro \
  --db-subnet-group-name "$SUBNET_GROUP" \
  --vpc-security-group-ids "$DB_SG" \
  --no-multi-az --no-publicly-accessible
aws rds wait db-instance-available --db-instance-identifier owm-prod-drill
```

Now run a one-off task from the existing migrate task definition, pointed at the
drill instance. It already has the DB secret and the private-subnet wiring; only
`DB_HOST` changes.

```bash
CLUSTER=owm-prod-cluster
TASK_DEF=$(aws cloudformation describe-stacks --stack-name OwmProdFoundation \
  --query "Stacks[0].Outputs[?OutputKey=='MigrateTaskDefinitionArn'].OutputValue" \
  --output text)
MIGRATE_SG=$(aws cloudformation describe-stacks --stack-name OwmProdFoundation \
  --query "Stacks[0].Outputs[?OutputKey=='MigrateSecurityGroupId'].OutputValue" \
  --output text)
SUBNETS=$(aws cloudformation describe-stacks --stack-name OwmProdFoundation \
  --query "Stacks[0].Outputs[?OutputKey=='PrivateSubnetIds'].OutputValue" \
  --output text | tr -d ' ')
DRILL_HOST=$(aws rds describe-db-instances --db-instance-identifier owm-prod-drill \
  --query 'DBInstances[0].Endpoint.Address' --output text)

cat > /tmp/verify-overrides.json <<JSON
{
  "containerOverrides": [
    {
      "name": "migrate",
      "environment": [{ "name": "DB_HOST", "value": "$DRILL_HOST" }],
      "command": [
        "sh",
        "-c",
        "cd /app/packages/core && node --input-type=module -e 'import postgres from \"postgres\"; const sql = postgres({ host: process.env.DB_HOST, port: process.env.DB_PORT, database: process.env.DB_NAME, username: process.env.DB_USER, password: process.env.DB_PASSWORD, ssl: \"require\" }); const [r] = await sql.unsafe(\"select (select count(*) from users) as users, (select count(*) from comparisons) as comparisons, (select count(*) from responses) as responses, (select count(*) from activity_events) as events\"); console.log(JSON.stringify(r)); await sql.end();'"
      ]
    }
  ]
}
JSON

TASK_ARN=$(aws ecs run-task \
  --cluster "$CLUSTER" \
  --task-definition "$TASK_DEF" \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$MIGRATE_SG],assignPublicIp=DISABLED}" \
  --overrides file:///tmp/verify-overrides.json \
  --query 'tasks[0].taskArn' --output text)
echo "$TASK_ARN"
```

Read the output. The task writes to the migrate log group; `run-task` itself
only returns the task ARN. Follow it live (Ctrl-C once the JSON counts line
appears):

```bash
aws logs tail /aws/ecs/owm-prod/migrate --follow --since 5m
```

Or wait for the task to stop, then read just that task's stream and its exit
code. This is the form to keep in the runbook, because it fails loudly:

```bash
aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$TASK_ARN"

STREAM=$(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$TASK_ARN" \
  --query 'tasks[0].containers[0].logStreamName' --output text)
aws logs get-log-events \
  --log-group-name /aws/ecs/owm-prod/migrate \
  --log-stream-name "$STREAM" \
  --query 'events[].message' --output text

aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$TASK_ARN" \
  --query 'tasks[0].containers[0].exitCode' --output text   # expect 0
```

If you already ran `run-task` without capturing the ARN, find the most recent
migrate task:

```bash
TASK_ARN=$(aws ecs list-tasks --cluster "$CLUSTER" --family owm-prod-migrate \
  --desired-status STOPPED --query 'taskArns[0]' --output text)
```

CloudWatch can lag the task by a few seconds; if `get-log-events` returns
nothing, wait and run it again. Expect a line like
`{"users":…,"comparisons":…,"responses":…,"events":…}` with non-zero counts —
the same shape as production, not zero. Record the numbers, then delete the
drill instance — it costs money immediately:

```bash
aws rds delete-db-instance \
  --db-instance-identifier owm-prod-drill \
  --skip-final-snapshot --delete-automated-backups
```

### 2.4 Restore path — implemented in the stack

The Foundation stack restores from a snapshot when `OWM_DB_SNAPSHOT_IDENTIFIER`
is set (`dbSnapshotIdentifier` in `DeploymentConfig`). The CDK app reads the
`OWM_*` variable directly, so `deploy.sh` has no new flag; it does notice the
run that creates the stack and skips the pre-migration snapshot it would
otherwise take. When the variable is set, the stack:

- creates `rds.DatabaseInstanceFromSnapshot` instead of an empty
  `rds.DatabaseInstance`, keeping the same subnet group, security groups,
  Multi-AZ setting, deletion protection and `RETAIN` policy;
- generates a fresh `owm-prod/database` secret and lets CloudFormation reset the
  restored instance's master password to it. The username stays `owm` because it
  comes from the snapshot, so the password saved in §2.5 is not needed for the
  relaunch (keep it for the drill and the manual fallback);
- takes the engine version and the allocated storage from the snapshot, so an
  automatic minor upgrade or storage autoscaling between the snapshot and the
  relaunch cannot make the restore fail.

**This mode is permanent once used.** `DBSnapshotIdentifier` becomes part of the
instance's definition. Unsetting `OWM_DB_SNAPSHOT_IDENTIFIER` switches the stack
back to creating an empty instance, and the changed `DBName` / `MasterUsername`
replace the restored database. Keep the variable in `prod.env` for every later
deploy, and update it to the new snapshot the next time you hibernate.

Test the template before you tear down production:

```bash
export AWS_PROFILE=owm-prod AWS_REGION=ap-southeast-1
source prod.env
export OWM_DB_SNAPSHOT_IDENTIFIER=owm-prod-hibernate-test
pnpm cdk:synth
```

Expect one `AWS::RDS::DBInstance` with `DBSnapshotIdentifier` set and no
`DBName`, `MasterUsername`, `EngineVersion` or `AllocatedStorage`, plus a secret
named `owm-prod/database`. Unset the variable again for any deploy you run
before teardown.

The interim path remains if you choose not to use the stack: deploy the new
empty stack, restore the snapshot to a temporary instance, and copy the data
across with a one-off `postgres:17` task (`pg_dump | psql`). It works, but it is
a live operation against both databases and needs the old and new passwords at
once.

If you do neither, do **not** delete the RDS instance: keeping it costs about
$80/month and defeats the exercise.

### 2.5 Save the settings that die with the stack

Put these in a password manager, not in the repo:

- `owm-prod/database` — username and password. The restore in §2.4 generates a
  new secret, so this is only needed for the drill and the manual-copy fallback.
- `owm-prod/openrouter-api-key` — the provider key.
- The alarm owner and the SES identity/From address (`prod.env` already has
  these, but confirm).
- The current image tag: `git rev-parse HEAD`.

The auth secret does not need saving: a new one signs everyone out, which is
acceptable after a hibernation.

Record the identifiers you will need on relaunch:

```bash
aws cloudformation describe-stacks --stack-name OwmProdFoundation \
  --query 'Stacks[0].Outputs[?starts_with(OutputKey,`Exports`)==`false`]' \
  --output table
```

Tag the commit you hibernated from, so the code and the snapshot are paired:

```bash
git tag prod-hibernate-2026-12-03
git push origin prod-hibernate-2026-12-03
```

---

## 3. Teardown

Do these in order. CDK needs the same environment it deployed with. If you are
in a fresh shell, set the three values again first — `$SNAP` is the id printed
at the end of §2.3:

```bash
export AWS_PROFILE=owm-prod AWS_REGION=ap-southeast-1
source prod.env
DB_ID=$(aws cloudformation describe-stacks --stack-name OwmProdFoundation \
  --query "Stacks[0].Outputs[?OutputKey=='DatabaseInstanceIdentifier'].OutputValue" \
  --output text)
SNAP=<the snapshot id from §2.3>
```

Each `cdk destroy` prompts for confirmation.

### 3.1 Destroy Ops

```bash
pnpm --filter @owm/infra exec cdk destroy OwmProdOps
```

This removes the alarms, the SNS topic and the budgets. If you want a residual
spend guard, create a standalone $10 budget afterwards; there is nothing left
for the stack's alarms to watch.

### 3.2 Destroy App

The ALB and the RDS instance both have deletion protection. Disable the ALB's,
then destroy the stack. The site goes offline here.

```bash
ALB_ARN=$(aws elbv2 describe-load-balancers \
  --query "LoadBalancers[?contains(LoadBalancerName,'OwmPro')].LoadBalancerArn | [0]" \
  --output text)
aws elbv2 modify-load-balancer-attributes \
  --load-balancer-arn "$ALB_ARN" \
  --attributes Key=deletion_protection.enabled,Value=false

pnpm --filter @owm/infra exec cdk destroy OwmProdApp
```

### 3.3 Delete the database

Disable protection and delete the instance. Do **not** ask for a final snapshot:
`$SNAP` is the backup of record, and a second snapshot doubles the storage bill.

```bash
aws rds modify-db-instance \
  --db-instance-identifier "$DB_ID" \
  --no-deletion-protection --apply-immediately
aws rds wait db-instance-available --db-instance-identifier "$DB_ID"

aws rds delete-db-instance \
  --db-instance-identifier "$DB_ID" \
  --skip-final-snapshot --delete-automated-backups
aws rds wait db-instance-deleted --db-instance-identifier "$DB_ID"
```

### 3.4 Destroy Foundation

```bash
pnpm --filter @owm/infra exec cdk destroy OwmProdFoundation
```

This removes the VPC, NAT gateways, Redis, ECS cluster and task definitions. It
**leaves** the ECR repositories, log groups and the access-log bucket because
they are `RETAIN`. It also deletes the three secrets (with a 30-day recovery
window) and the SES identity.

### 3.5 Destroy the CI role

```bash
pnpm --filter @owm/infra exec cdk destroy OwmProdCi
```

This removes `owm-prod-github-deploy` and, if CDK created it, the GitHub OIDC
provider. If the provider was imported with `OWM_GITHUB_OIDC_PROVIDER_ARN`,
check that nothing else in the account uses it before deleting the stack.

### 3.6 Prune the retained snapshots

There were ten `owm-prod-pre-*` snapshots of a 100 GB instance. They are
incremental, so the saving is smaller than 10 × 100 GB, but they are still
unbounded growth. Keep `$SNAP` and delete the rest:

```bash
aws rds describe-db-snapshots --snapshot-type manual \
  --query 'DBSnapshots[].DBSnapshotIdentifier' --output text
# For each one that is not $SNAP:
aws rds delete-db-snapshot --db-snapshot-identifier <old-snapshot-id>
```

Keep one old pre-release snapshot only if you have a reason to revisit that
release. Otherwise it is pure storage cost.

`$SNAP` is not just the backup: the relaunched Foundation stack references it in
`OWM_DB_SNAPSHOT_IDENTIFIER` (§2.4). Keep it for as long as the restored
environment exists, and keep a note of its id outside the repo.

### 3.7 What to do with the retained leftovers

| Leftover | Recommendation |
|---|---|
| ECR repos + images | Keep. ~$0.50/month and lets relaunch use `IMAGE_TAG=<sha> SKIP_BUILD=1` |
| Web/worker/migrate log groups | Keep. Small, and the Dec 2 request logs are incident evidence; they expire at 90 days |
| ALB access-log bucket | Keep for the 90-day audit window; it self-empties via the lifecycle rule |
| Secrets | Already gone. Names are reserved for 30 days |
| Budgets/alarms | Gone with `OwmProdOps` |

### 3.8 Verify the spend stopped

```bash
aws ecs list-clusters
aws rds describe-db-instances --query 'DBInstances[].DBInstanceIdentifier'
aws elasticache describe-replication-groups --query 'ReplicationGroups[].ReplicationGroupId'
aws ec2 describe-nat-gateways --filter Name=state,Values=available --query 'NatGateways[].NatGatewayId'
aws elbv2 describe-load-balancers --query 'LoadBalancers[].LoadBalancerName'
```

Expect empty results for every one. Then check Cost Explorer tomorrow: the daily
number should fall from ~$13.80 to under $1. If it does not, something is still
running — most often a NAT gateway or the RDS instance.

---

## 4. Cost after

| Item | Approx. USD/month |
|---|---|
| One RDS snapshot of the 100 GB instance (billed on used bytes) | 2–10 |
| ECR images (~4.5 GB) | 0.50 |
| Route 53 hosted zone | 0.50 |
| S3 access logs (expiring) and log groups | ~0 |
| **Total** | **≈ $3–12** |

Domain registration (~$15–20/year) is separate. The snapshot is the main line
item, and the restored stack keeps referencing it (§2.4), so keep one. An S3
dump is cheaper but slower to restore and cannot feed the stack path.

---

## 5. Relaunch

When you are ready, the order is the same as the first deploy:
`Foundation → migration → App → Ops`, with one difference — the database comes
from `$SNAP` instead of being empty.

1. **Free the old secret names if relaunching within 30 days.** The names are
   reserved after a teardown. The stack creates all three secrets itself, so
   force-delete them; do not restore them, because a restored secret occupies
   the name and the new stack cannot create its own:
   ```bash
   aws secretsmanager list-secrets \
     --query "SecretList[?starts_with(Name,'owm-prod/')].Name" --output text
   aws secretsmanager delete-secret --secret-id owm-prod/<name> \
     --force-delete-without-recovery
   ```
2. **Restore the database.** Put the snapshot id in `prod.env` (not only in the
   shell), because every later deploy of the restored environment must keep it:
   ```bash
   source prod.env
   export OWM_DB_SNAPSHOT_IDENTIFIER="$SNAP"
   # Persist the same line in prod.env: later deploys need it too.
   pnpm deploy:prod
   ```
   The first deploy stops at the empty provider-key guard; that is expected.
   Without the variable, deploy first, then restore `$SNAP` to a temporary
   instance and copy the data into the new empty database before pointing
   traffic at it.
3. **Put the provider key back** into the new `owm-prod/openrouter-api-key`
   secret. The deploy stops at the empty-key guard, exactly as on the first
   release.
4. **Re-verify SES.** CDK recreates the identity and DKIM records. Wait for
   `Verified: true` and `Dkim: SUCCESS` before testing magic links:
   ```bash
   aws sesv2 get-email-identity --email-identity openweightmodels.net \
     --query '{Verified:VerifiedForSendingStatus,Dkim:DkimAttributes.Status}'
   ```
5. **Recreate `OwmProdCi`** and update the GitHub `production` environment's
   `AWS_DEPLOY_ROLE_ARN`.
6. **Run the launch checklist** in [`docs/PRODUCTION.md`](PRODUCTION.md) §9,
   starting with `/api/health`, one magic link and one settled Run.

Do not assume the relaunch is done when CloudFormation says `UPDATE_COMPLETE`.
The health endpoint, a real sign-in and a real provider call are the proof.

---

## 6. While it is hibernated

Use staging (still ~$75/month) for the defence work. The point is to make the
next production run defensible before it exists.

- **Restore, twice.** Do the §2.3 drill end to end, then delete it and do it
  again from the runbook alone. The second time is the one that counts.
- **Roll back.** Pin a service to the previous task definition, watch
  `services-stable`, and confirm a published Comparison still loads.
- **Fire the alarms.** Stop the worker, force a 5xx, fill the queue. Confirm the
  email arrives and the budget is visible.
- **Fix the input validation.** A malformed comparison id must return 404 and a
  non-numeric SSE cursor must return 400, before either reaches Postgres. Add
  tests for both.
- **Narrow the deploy role.** `AdministratorAccess` on the OIDC role is a
  relaunch blocker, not a nice-to-have.
- **Put WAF or ALB edge rate limiting in front of staging**, then decide it is
  part of the relaunch. The app-level limiter held on 2 December, but it is the
  only line of defence.
- **Read the five flows you cannot explain** — sign-in, create, worker Run, SSE,
  publish — against [`BACKEND.md`](../BACKEND.md), [`GLOSSARY.md`](../GLOSSARY.md)
  and the ADRs. Write the incident runbook: detect, roll back, take it down,
  restore.

Relaunch when you can answer: *what do I do in the first ten minutes of an
incident?*

---

## 7. Checklist

Pre-flight:

- [ ] Dec 2 traffic triaged; the operator of `191.124.248.9` identified.
- [ ] Invitees told; content they care about exported.
- [ ] Non-terminal Responses settled or marked failed.
- [ ] `$SNAP` taken and `db-snapshot-completed` returned.
- [ ] Restore drill passed; counts recorded; drill instance deleted.
- [ ] Restore path synth-tested (§2.4).
- [ ] DB password, provider key and image tag saved outside the repo.
- [ ] Commit tagged `prod-hibernate-<date>`.

Teardown:

- [ ] `OwmProdOps` destroyed.
- [ ] ALB deletion protection disabled; `OwmProdApp` destroyed.
- [ ] RDS deletion protection disabled; instance deleted with `--skip-final-snapshot`.
- [ ] `OwmProdFoundation` destroyed.
- [ ] `OwmProdCi` destroyed.
- [ ] Ten old `owm-prod-pre-*` snapshots deleted; one kept.
- [ ] No ECS cluster, RDS instance, Redis group, NAT gateway or ALB remains.
- [ ] Cost Explorer drops below $1/day.

Relaunch:

- [ ] Database restored from `$SNAP`; `OWM_DB_SNAPSHOT_IDENTIFIER` persisted in `prod.env`.
- [ ] Provider key restored; deploy passed the guard.
- [ ] SES identity verified and DKIM `SUCCESS`.
- [ ] `OwmProdCi` recreated; GitHub environment updated.
- [ ] `/api/health` returns 200; one magic link; one settled Run.
- [ ] `docs/PRODUCTION.md` §9 checklist completed.

# Redshift Backup Manager - Test Environment

Standalone CDK project that provisions a Redshift cluster with sample data and a manual snapshot for testing the Redshift Backup Manager application.

## What Gets Created

- VPC with public and private subnets across 2 AZs (with NAT gateway)
- Redshift Provisioned cluster (single-node `dc2.large`) in private subnets
- Admin credentials stored in AWS Secrets Manager
- Security group allowing inbound port 5439 from within the VPC
- 3 sample tables seeded via Redshift Data API:
  - `public.customers` — ~20 rows (customer_id, name, email, created_at)
  - `public.products` — ~15 rows (product_id, name, category, price)
  - `public.sales` — ~50 rows (sale_id, customer_id, product_id, quantity, sale_date, amount)
- Manual snapshot `test-snapshot-001` tagged with `Environment=test` and `Project=redshift-backup-manager`

## Prerequisites

- Node.js 20 (install via `nvm use 20`)
- AWS CDK bootstrapped in your target account/region (`npx cdk bootstrap`)
- AWS credentials configured (`aws configure` or environment variables)

## Deploy

```bash
npm install
npx cdk deploy
```

## Cleanup

```bash
npx cdk destroy
```

## Stack Outputs

| Output | Description |
|--------|-------------|
| ClusterEndpoint | Redshift cluster endpoint address |
| ClusterIdentifier | Redshift cluster identifier |
| DatabaseName | Default database name (`dev`) |
| AdminSecretArn | Secrets Manager ARN for admin credentials |
| SnapshotIdentifier | Manual snapshot identifier (`test-snapshot-001`) |

## Cost Warning

This stack creates a Redshift `ra3.xlplus` single-node cluster billed at on-demand pricing (~$1.086/hour). Destroy the stack when not actively testing to avoid unnecessary charges.

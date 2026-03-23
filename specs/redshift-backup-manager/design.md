# Design Document: Redshift Backup Manager

## Overview

Redshift Backup Manager is a web application that provides a streamlined workflow for managing Amazon Redshift table-level backup and restore operations. The system follows a modular microservice architecture with three backend services (Snapshot, Table, Restore), each deployed as independent Python Lambda functions behind an API Gateway with Cognito-based OIDC authentication. The frontend is a ReactJS single-page application using Cloudscape Design System, hosted on S3 + CloudFront. All infrastructure is defined using CDK TypeScript.

### Key Design Decisions

1. **Microservice per domain**: Each service (Snapshot, Table, Restore) is an independent Lambda function with its own IAM role, following the principle of least privilege.
2. **API Gateway + Cognito Authorizer**: All API requests are authenticated at the gateway level using Cognito JWT tokens, so Lambda functions do not need to handle auth logic.
3. **DynamoDB for job tracking only**: DynamoDB stores Restore_Job records. Snapshot and table data are fetched directly from the Redshift API (no caching) to ensure freshness.
4. **Redshift table restore constraints**: A table can only be restored to the same cluster that the snapshot was taken from. Only one table restore can run at a time per cluster. The target table name must not already exist. Tables with interleaved sort keys cannot be restored.
5. **Cross-account via STS AssumeRole**: Each target account has a pre-configured IAM role. The Lambda functions assume that role to access Redshift resources in the target account.

## Architecture

```mermaid
graph TB
    subgraph Frontend
        UI[ReactJS + Cloudscape<br/>S3 + CloudFront]
    end

    subgraph Auth
        Cognito[Cognito User Pool<br/>+ OIDC IdP]
    end

    subgraph API Layer
        APIGW[API Gateway<br/>REST API + Cognito Authorizer]
    end

    subgraph Backend Services
        SnapshotFn[Snapshot Lambda<br/>Python]
        TableFn[Table Lambda<br/>Python]
        RestoreFn[Restore Lambda<br/>Python]
    end

    subgraph Data
        DDB[(DynamoDB<br/>RestoreJobs Table)]
        Redshift[(Amazon Redshift<br/>Clusters)]
    end

    subgraph Cross-Account
        STS[STS AssumeRole]
        RemoteRedshift[(Remote Account<br/>Redshift)]
    end

    UI -->|OIDC Auth Flow| Cognito
    UI -->|REST API + JWT| APIGW
    APIGW -->|Cognito Authorizer| Cognito
    APIGW --> SnapshotFn
    APIGW --> TableFn
    APIGW --> RestoreFn
    SnapshotFn -->|DescribeClusterSnapshots| Redshift
    SnapshotFn -->|AssumeRole| STS
    STS --> RemoteRedshift
    TableFn -->|Data API ExecuteStatement| Redshift
    RestoreFn -->|RestoreTableFromClusterSnapshot| Redshift
    RestoreFn --> DDB
```

### Request Flow

```mermaid
sequenceDiagram
    participant User
    participant WebUI as Web UI
    participant Cognito
    participant APIGW as API Gateway
    participant Lambda as Lambda Function
    participant Redshift
    participant DDB as DynamoDB

    User->>WebUI: Access application
    WebUI->>Cognito: Redirect to Hosted UI
    Cognito->>User: OIDC login page
    User->>Cognito: Authenticate
    Cognito->>WebUI: Authorization code
    WebUI->>Cognito: Exchange code for tokens
    Cognito->>WebUI: ID + Access + Refresh tokens

    User->>WebUI: Browse snapshots
    WebUI->>APIGW: GET /snapshots (Bearer token)
    APIGW->>Cognito: Validate JWT
    APIGW->>Lambda: Invoke Snapshot Lambda
    Lambda->>Redshift: DescribeClusterSnapshots
    Redshift->>Lambda: Snapshot list
    Lambda->>APIGW: JSON response
    APIGW->>WebUI: Snapshot list

    User->>WebUI: Restore table
    WebUI->>APIGW: POST /restore-jobs (Bearer token)
    APIGW->>Lambda: Invoke Restore Lambda
    Lambda->>Redshift: RestoreTableFromClusterSnapshot
    Lambda->>DDB: Create Restore_Job record
    Lambda->>APIGW: Job ID + status
    APIGW->>WebUI: Restore job created
```

## Components and Interfaces

### API Endpoints

| Method | Path | Lambda | Description |
|--------|------|--------|-------------|
| GET | /snapshots | Snapshot Lambda | List snapshots with optional filters |
| GET | /snapshots/{snapshotId}/tables | Table Lambda | List tables in a snapshot |
| POST | /restore-jobs | Restore Lambda | Create a new table restore job |
| GET | /restore-jobs | Restore Lambda | List all restore jobs |
| GET | /restore-jobs/{jobId} | Restore Lambda | Get restore job status |

### Snapshot Lambda

**Handler**: `snapshot_handler.handler`

**GET /snapshots**
- Query parameters: `cluster_id` (optional), `snapshot_type` (optional: automated|manual), `tag_key` (optional), `tag_value` (optional), `account_id` (optional, for cross-account), `page_size` (optional, default 50), `next_token` (optional)
- If `account_id` is provided, assumes the Cross_Account_Role for that account via STS
- Calls `redshift.describe_cluster_snapshots()` with appropriate filters
- Returns paginated list of snapshot summaries

**Response format**:
```json
{
  "items": [
    {
      "snapshot_id": "string",
      "cluster_id": "string",
      "creation_time": "ISO8601",
      "status": "available|creating|failed|deleted",
      "snapshot_type": "automated|manual",
      "owner_account": "string",
      "size_in_mb": 0,
      "tags": {}
    }
  ],
  "next_token": "string|null"
}
```

### Table Lambda

**Handler**: `table_handler.handler`

**GET /snapshots/{snapshotId}/tables**
- Path parameter: `snapshotId`
- Query parameters: `database` (optional filter), `page_size` (optional, default 100), `next_token` (optional)
- Looks up the snapshot's `cluster_identifier` via `describe_cluster_snapshots()`
- Queries the source cluster using the Redshift Data API: `EXECUTE STATEMENT` on `SELECT schemaname, tablename FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')`
- If `database` filter is provided, queries only that database

**Design Note**: Redshift does not provide a direct API to list tables within a snapshot without restoring. This design queries the source cluster (identified by the snapshot's `cluster_identifier`) using the Redshift Data API. This requires the source cluster to be running. If the cluster is not available, the API returns a 409 status with a message indicating the cluster must be running to browse tables.

**Response format**:
```json
{
  "items": [
    {
      "database_name": "string",
      "schema_name": "string",
      "table_name": "string"
    }
  ],
  "next_token": "string|null"
}
```

### Restore Lambda

**Handler**: `restore_handler.handler`

**POST /restore-jobs**
- Request body:
```json
{
  "snapshot_id": "string",
  "source_database": "string",
  "source_schema": "string",
  "source_table": "string",
  "target_cluster_id": "string",
  "target_database": "string",
  "target_schema": "string",
  "target_table": "string"
}
```
- Validates all required fields are present and non-empty
- Calls `redshift.restore_table_from_cluster_snapshot()`
- Creates a Restore_Job record in DynamoDB with status PENDING
- Returns job ID and initial status

**GET /restore-jobs**
- Query parameters: `page_size` (optional, default 20), `next_token` (optional)
- Queries DynamoDB RestoreJobs table, sorted by creation time descending
- Returns paginated list of restore jobs

**GET /restore-jobs/{jobId}**
- Retrieves job from DynamoDB
- Calls `redshift.describe_table_restore_status()` to sync latest status
- Updates DynamoDB record if status changed
- Returns current job details

**Restore Job Response format**:
```json
{
  "job_id": "string",
  "snapshot_id": "string",
  "source_database": "string",
  "source_schema": "string",
  "source_table": "string",
  "target_cluster_id": "string",
  "target_database": "string",
  "target_schema": "string",
  "target_table": "string",
  "status": "PENDING|IN_PROGRESS|SUCCEEDED|FAILED|CANCELED",
  "error_message": "string|null",
  "created_at": "ISO8601",
  "updated_at": "ISO8601",
  "request_id": "string",
  "requested_by": "string"
}
```

### Shared Utilities

A shared Python utility layer (`backend/common/`) used by all Lambda functions:
- `response.py`: Standard JSON response builder with status codes
- `pagination.py`: Pagination parameter parsing and response formatting
- `validation.py`: Request parameter validation helpers
- `exceptions.py`: Custom exception classes mapped to HTTP status codes
- `cross_account.py`: STS AssumeRole helper for cross-account access

### Frontend Components (ReactJS + Cloudscape)

| Component | Cloudscape Components Used | Description |
|-----------|---------------------------|-------------|
| AppLayout | AppLayout, SideNavigation | Main layout with navigation |
| SnapshotListPage | Table, TextFilter, Select, Pagination, Header | Browse and filter snapshots |
| TableListPage | Table, BreadcrumbGroup, Header | View tables in a snapshot |
| RestoreFormModal | Modal, Form, FormField, Input, Select, Button | Configure table restore |
| RestoreJobsPage | Table, StatusIndicator, Pagination | View restore job history |
| LoginCallback | SpaceBetween, Spinner | Handle OIDC callback |

### CDK Infrastructure Constructs

| Construct | Resources |
|-----------|-----------|
| AuthConstruct | Cognito User Pool, OIDC IdP, App Client, Domain |
| ApiConstruct | API Gateway REST API, Cognito Authorizer, Resources, Methods |
| SnapshotServiceConstruct | Snapshot Lambda, IAM Role (redshift:DescribeClusterSnapshots, sts:AssumeRole) |
| TableServiceConstruct | Table Lambda, IAM Role (redshift:DescribeClusterSnapshots, redshift-data:ExecuteStatement, redshift-data:GetStatementResult, redshift-data:DescribeStatement) |
| RestoreServiceConstruct | Restore Lambda, IAM Role (redshift:RestoreTableFromClusterSnapshot, redshift:DescribeTableRestoreStatus, dynamodb:PutItem, dynamodb:GetItem, dynamodb:Query, sts:AssumeRole) |
| DataConstruct | DynamoDB RestoreJobs table |
| FrontendConstruct | S3 Bucket, CloudFront Distribution, OAI |

## Data Models

### DynamoDB: RestoreJobs Table

| Attribute | Type | Key | Description |
|-----------|------|-----|-------------|
| job_id | String | PK | UUID generated on creation |
| created_at | String (ISO8601) | SK | Creation timestamp |
| snapshot_id | String | - | Source snapshot identifier |
| source_database | String | - | Source database name |
| source_schema | String | - | Source schema name |
| source_table | String | - | Source table name |
| target_cluster_id | String | - | Target cluster identifier |
| target_database | String | - | Target database name |
| target_schema | String | - | Target schema name |
| target_table | String | - | Target table name |
| status | String | - | PENDING, IN_PROGRESS, SUCCEEDED, FAILED, CANCELED |
| error_message | String | - | Error details if failed |
| updated_at | String (ISO8601) | - | Last update timestamp |
| request_id | String | - | Redshift table restore request ID |
| requested_by | String | - | Cognito user sub from JWT token |

**GSI: StatusIndex**
- PK: `status`
- SK: `created_at`
- Use case: Query jobs by status

### API Error Response Format

```json
{
  "error_code": "VALIDATION_ERROR|NOT_FOUND|UPSTREAM_ERROR|INTERNAL_ERROR|ACCESS_DENIED",
  "error_message": "Human-readable error description"
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Snapshot response completeness

*For any* set of snapshots returned by the Redshift DescribeClusterSnapshots API, the Snapshot_Service response should contain all snapshots, and each snapshot should include snapshot_id, cluster_id, creation_time, status, size_in_mb, snapshot_type, and owner_account fields.

**Validates: Requirements 2.1, 2.2**

### Property 2: Snapshot filtering correctness

*For any* filter (cluster_id, snapshot_type, or tag key/value) applied to the snapshot list request, all returned snapshots should match the specified filter criteria, and no matching snapshots should be omitted.

**Validates: Requirements 2.3, 2.4, 2.5**

### Property 3: Upstream API error propagation

*For any* Redshift API call that raises an exception, the corresponding service should return an HTTP 502 status code with an error response containing error_code and error_message fields.

**Validates: Requirements 2.6, 4.6**

### Property 4: Table response completeness

*For any* valid snapshot identifier where the source cluster is running, the Table_Service response should include all tables, and each table entry should contain database_name, schema_name, and table_name fields.

**Validates: Requirements 3.1, 3.2**

### Property 5: Restore job persistence round-trip

*For any* valid restore request, after the Restore_Service creates a Restore_Job, querying DynamoDB with the returned job_id should yield a record with all the original request parameters preserved.

**Validates: Requirements 4.1, 4.2**

### Property 6: Restore job status synchronization

*For any* Restore_Job, when queried via GET /restore-jobs/{jobId}, the returned status should reflect the latest status from the Redshift DescribeTableRestoreStatus API, and the DynamoDB record should be updated accordingly.

**Validates: Requirements 4.3**

### Property 7: Restore job list ordering

*For any* set of Restore_Job records in DynamoDB, the GET /restore-jobs endpoint should return them sorted by created_at in descending order (newest first).

**Validates: Requirements 4.4**

### Property 8: Invalid input rejection

*For any* restore request with missing or empty required fields (snapshot_id, source_database, source_schema, source_table, target_cluster_id, target_database, target_schema, target_table), the Restore_Service should return HTTP 400 with a validation error message identifying the invalid fields. Similarly, for any invalid or missing JWT token, the API should return HTTP 401.

**Validates: Requirements 1.5, 4.5**

### Property 9: API response format consistency

*For any* API endpoint response (success or error), the response body should be valid JSON. Error responses should always contain error_code and error_message fields.

**Validates: Requirements 5.1, 5.6**

### Property 10: Pagination correctness

*For any* list endpoint, when page_size is specified, the number of returned items should not exceed page_size. When more items exist beyond the current page, a non-null next_token should be returned. Iterating through all pages using next_token should yield all items without duplicates or omissions.

**Validates: Requirements 5.4**

### Property 11: Cross-account role selection

*For any* request specifying a target account_id, the service should assume the Cross_Account_Role configured for that account before making Redshift API calls, and the resulting API calls should operate on resources in the target account.

**Validates: Requirements 8.1, 8.2, 8.3**

### Property 12: Cross-account error handling

*For any* STS AssumeRole call that fails (access denied, role not found, etc.), the service should return HTTP 403 with an error message describing the cross-account access failure.

**Validates: Requirements 8.5**

## Error Handling

### Error Categories

| Category | HTTP Code | error_code | Trigger |
|----------|-----------|------------|---------|
| Validation | 400 | VALIDATION_ERROR | Missing/invalid request parameters |
| Authentication | 401 | UNAUTHORIZED | Invalid/expired/missing JWT token |
| Access Denied | 403 | ACCESS_DENIED | Cross-account AssumeRole failure |
| Not Found | 404 | NOT_FOUND | Snapshot or job ID does not exist |
| Conflict | 409 | CONFLICT | Source cluster not running (for table browsing) |
| Upstream Error | 502 | UPSTREAM_ERROR | Redshift API call failure |
| Internal Error | 500 | INTERNAL_ERROR | Unexpected Lambda errors |

### Error Handling Strategy

1. **Lambda-level**: Each Lambda function wraps its handler in a try/except block. Known exceptions (validation, not found, upstream) are caught and mapped to appropriate HTTP responses. Unknown exceptions return 500.
2. **API Gateway-level**: Cognito authorizer handles 401 responses for invalid tokens. Gateway integration errors return 502.
3. **Frontend-level**: The Web_UI displays errors using Cloudscape Flashbar component. Network errors trigger a retry prompt. 401 errors trigger token refresh or re-authentication.

## Testing Strategy

### Unit Tests

Unit tests verify specific examples, edge cases, and error conditions for each Lambda function:

- **Snapshot Lambda**: Test with mocked Redshift API responses, verify correct field mapping, filter application, and error handling
- **Table Lambda**: Test with mocked Data API responses, verify table list parsing and error cases (cluster not running)
- **Restore Lambda**: Test with mocked Redshift and DynamoDB clients, verify job creation, status sync, and validation
- **Shared utilities**: Test response builder, pagination parser, validation helpers, and cross-account helper

### Property-Based Tests

Property-based tests verify universal properties across randomly generated inputs. Use the `hypothesis` library for Python.

Configuration:
- Minimum 100 iterations per property test
- Each test tagged with: **Feature: redshift-backup-manager, Property {number}: {property_text}**
- Each correctness property implemented as a single property-based test

Key property tests:
- **Property 2**: Generate random snapshot lists and random filters, verify all returned items match filter
- **Property 5**: Generate random restore request payloads, verify round-trip persistence to DynamoDB (mocked)
- **Property 7**: Generate random lists of Restore_Job records with random timestamps, verify descending sort order
- **Property 8**: Generate random request bodies with randomly removed/emptied fields, verify 400 response
- **Property 9**: For any API response (success or error), verify valid JSON structure
- **Property 10**: Generate random item lists and page sizes, verify pagination invariants

### CDK Tests

- CDK assertion tests to verify infrastructure resources are correctly defined
- Snapshot tests for stack templates
- Verify IAM roles follow least-privilege principle

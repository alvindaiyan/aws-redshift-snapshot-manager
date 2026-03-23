# Implementation Plan: Redshift Backup Manager

## Overview

Implement a modular web application for Redshift table-level backup and restore management. The backend consists of three Python Lambda microservices (Snapshot, Table, Restore) behind API Gateway with Cognito auth. The frontend is a ReactJS + Cloudscape SPA. Infrastructure is defined with CDK TypeScript via projen. Each task builds incrementally, wiring components together as they are completed.

### Toolchain

- **Node.js**: Managed via nvm (use LTS v20 for CDK compatibility)
- **CDK**: Initialized with projen (`AwsCdkTypeScriptApp`)
- **Python**: Managed via uv + virtualenv (conda as base environment)
- **Frontend**: React + TypeScript with Cloudscape Design System

## Tasks

- [x] 1. Set up project structure and shared utilities
  - [x] 1.1 Initialize project structure and tooling
    - Use `nvm use 20` for Node.js LTS
    - Initialize CDK project with projen (`AwsCdkTypeScriptApp`) in `infra/`
    - Create `backend/` directory with `pyproject.toml` for uv
    - Run `uv venv` to create virtualenv, add dependencies: `boto3`, `hypothesis` (dev), `pytest` (dev)
    - Create `backend/common/`, `backend/snapshot/`, `backend/table/`, `backend/restore/`
    - Create `frontend/` directory (React init in later task)
    - _Requirements: 7.1_
  - [x] 1.2 Implement shared Python utilities
    - Create `backend/common/__init__.py`
    - Create `backend/common/response.py` with `success_response()` and `error_response()` helpers that produce standard JSON format
    - Create `backend/common/pagination.py` with `parse_pagination_params()` and `build_paginated_response()` helpers
    - Create `backend/common/validation.py` with `validate_required_fields()` helper
    - Create `backend/common/exceptions.py` with `ValidationError`, `NotFoundError`, `UpstreamError`, `AccessDeniedError` mapped to HTTP status codes
    - Create `backend/common/cross_account.py` with `get_boto3_client()` helper that optionally assumes a Cross_Account_Role via STS
    - _Requirements: 5.1, 5.4, 5.6, 8.1_
  - [ ]* 1.3 Write property tests for shared utilities
    - **Property 9: API response format consistency** - For any API response (success or error), verify valid JSON with correct structure
    - **Validates: Requirements 5.1, 5.6**
  - [ ]* 1.4 Write unit tests for shared utilities
    - Test response builder produces correct status codes and JSON structure
    - Test pagination parser handles edge cases (missing params, invalid values)
    - Test validation helper detects missing and empty fields
    - _Requirements: 5.1, 5.4, 5.6_

- [x] 2. Implement Snapshot Lambda
  - [x] 2.1 Implement snapshot_handler.py
    - Create `backend/snapshot/snapshot_handler.py` with `handler(event, context)` function
    - Parse query parameters: `cluster_id`, `snapshot_type`, `tag_key`, `tag_value`, `account_id`, `page_size`, `next_token`
    - Use `cross_account.get_boto3_client()` to get Redshift client (with optional AssumeRole for cross-account)
    - Call `redshift.describe_cluster_snapshots()` with filters
    - Map response to standard format with required fields (snapshot_id, cluster_id, creation_time, status, size_in_mb, snapshot_type, owner_account, tags)
    - Handle errors with appropriate HTTP status codes
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 8.1, 8.2_
  - [ ]* 2.2 Write property tests for Snapshot Lambda
    - **Property 1: Snapshot response completeness** - For any set of mocked snapshots, verify all are returned with all required fields
    - **Property 2: Snapshot filtering correctness** - For any filter applied, verify all returned snapshots match the filter
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5**
  - [ ]* 2.3 Write unit tests for Snapshot Lambda
    - Test successful snapshot listing with mocked Redshift API
    - Test each filter type (cluster_id, snapshot_type, tags)
    - Test error handling when Redshift API fails (502 response)
    - Test cross-account access with account_id parameter
    - _Requirements: 2.1, 2.3, 2.4, 2.5, 2.6, 8.2_

- [x] 3. Implement Table Lambda
  - [x] 3.1 Implement table_handler.py
    - Create `backend/table/table_handler.py` with `handler(event, context)` function
    - Parse path parameter `snapshotId` and query parameters `database`, `page_size`, `next_token`
    - Look up snapshot's cluster_identifier via `describe_cluster_snapshots()`
    - Use Redshift Data API `execute_statement()` to query `pg_catalog.pg_tables`
    - Poll `describe_statement()` until complete, then `get_statement_result()`
    - Map results to standard format with database_name, schema_name, table_name
    - Return 404 if snapshot not found, 409 if cluster not running
    - _Requirements: 3.1, 3.2, 3.3_
  - [ ]* 3.2 Write property tests for Table Lambda
    - **Property 4: Table response completeness** - For any mocked table data, verify all entries have database_name, schema_name, and table_name
    - **Validates: Requirements 3.1, 3.2**
  - [ ]* 3.3 Write unit tests for Table Lambda
    - Test successful table listing with mocked Data API
    - Test 404 when snapshot not found
    - Test 409 when cluster not running
    - _Requirements: 3.1, 3.2, 3.3_

- [~] 4. Checkpoint - Verify read-only services
  - Ensure all tests pass for shared utilities, Snapshot Lambda, and Table Lambda. Ask the user if questions arise.

- [x] 5. Implement Restore Lambda
  - [x] 5.1 Implement restore_handler.py
    - Create `backend/restore/restore_handler.py` with `handler(event, context)` function
    - Implement POST /restore-jobs: validate required fields, call `restore_table_from_cluster_snapshot()`, create DynamoDB record with UUID job_id and PENDING status, return job_id
    - Implement GET /restore-jobs: query DynamoDB sorted by created_at descending, return paginated list
    - Implement GET /restore-jobs/{jobId}: get from DynamoDB, call `describe_table_restore_status()` to sync status, update DynamoDB if changed, return job details
    - Extract `requested_by` from JWT claims in the event context
    - Support cross-account restore via `account_id` parameter and AssumeRole
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 8.3_
  - [ ]* 5.2 Write property tests for Restore Lambda
    - **Property 5: Restore job persistence round-trip** - For any valid restore request, verify the created job can be retrieved from DynamoDB with all original parameters
    - **Property 7: Restore job list ordering** - For any set of jobs with random timestamps, verify descending sort order
    - **Property 8: Invalid input rejection** - For any request with randomly removed/emptied required fields, verify 400 response with validation errors
    - **Validates: Requirements 4.1, 4.2, 4.4, 4.5, 1.5**
  - [ ]* 5.3 Write unit tests for Restore Lambda
    - Test successful restore job creation with mocked Redshift and DynamoDB
    - Test job status query with status sync
    - Test job list pagination
    - Test validation errors for incomplete requests
    - Test error handling when Redshift API fails
    - Test cross-account restore
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 8.3_

- [~] 6. Checkpoint - Verify all backend services
  - Ensure all tests pass for all three Lambda functions. Ask the user if questions arise.

- [x] 7. Implement CDK infrastructure
  - [x] 7.1 Initialize CDK project with projen
    - Run `nvm use 20` and initialize projen project with `AwsCdkTypeScriptApp` in `infra/`
    - Configure projen with CDK v2, add dependencies for constructs
    - Create `AuthConstruct` with Cognito User Pool, OIDC IdP configuration, App Client, and Hosted UI domain
    - Create `DataConstruct` with DynamoDB RestoreJobs table (PK: job_id, SK: created_at) and StatusIndex GSI
    - _Requirements: 7.1, 7.2, 7.5_
  - [x] 7.2 Create API and Lambda constructs
    - Create `SnapshotServiceConstruct` with Lambda function and IAM role (redshift:DescribeClusterSnapshots, sts:AssumeRole)
    - Create `TableServiceConstruct` with Lambda function and IAM role (redshift:DescribeClusterSnapshots, redshift-data:ExecuteStatement, redshift-data:GetStatementResult, redshift-data:DescribeStatement)
    - Create `RestoreServiceConstruct` with Lambda function and IAM role (redshift:RestoreTableFromClusterSnapshot, redshift:DescribeTableRestoreStatus, dynamodb:PutItem, dynamodb:GetItem, dynamodb:Query, sts:AssumeRole)
    - Create `ApiConstruct` with API Gateway REST API, Cognito Authorizer, and route definitions for all endpoints
    - _Requirements: 7.3, 7.4, 7.6, 8.4_
  - [x] 7.3 Create frontend hosting construct
    - Create `FrontendConstruct` with S3 bucket, CloudFront distribution, and OAI
    - Configure CloudFront to serve the React SPA with proper routing (index.html fallback)
    - _Requirements: 7.1_
  - [x] 7.4 Create main stack and wire constructs together
    - Create main stack that instantiates all constructs
    - Pass cross-construct references (Cognito User Pool to API, DynamoDB table to Restore Lambda, etc.)
    - Define CDK context parameters for OIDC provider URL, client ID, and cross-account role ARNs
    - _Requirements: 7.1_
  - [ ]* 7.5 Write CDK assertion tests
    - Verify Cognito User Pool and OIDC IdP are created
    - Verify API Gateway has Cognito Authorizer
    - Verify each Lambda has correct IAM permissions (least-privilege)
    - Verify DynamoDB table has correct key schema and GSI
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.6_

- [~] 8. Checkpoint - Verify infrastructure
  - Ensure `npx projen build` succeeds and all CDK tests pass. Ask the user if questions arise.

- [x] 9. Create Redshift test environment
  - [x] 9.1 Create CDK project for test environment
    - Create `test-environment/` directory with a standalone CDK TypeScript project
    - Define a VPC with public and private subnets (2 AZs)
    - Define a Redshift Provisioned cluster (single-node `dc2.large` for cost efficiency)
    - Configure cluster with admin credentials stored in Secrets Manager
    - Create a Redshift subnet group and security group (allow inbound 5439 from VPC)
    - Output cluster endpoint, database name, and Secrets Manager ARN
  - [x] 9.2 Create sample data seeding via Custom Resource
    - Create a Lambda-backed Custom Resource that runs after cluster creation
    - Use Redshift Data API (`execute_statement`) to create sample database objects:
      - Schema: `public`
      - Table `customers` (customer_id INT, name VARCHAR, email VARCHAR, created_at TIMESTAMP) with ~20 rows
      - Table `products` (product_id INT, name VARCHAR, category VARCHAR, price DECIMAL) with ~15 rows
      - Table `sales` (sale_id INT, customer_id INT, product_id INT, quantity INT, sale_date DATE, amount DECIMAL) with ~50 rows
    - Lambda waits for each statement to complete using `describe_statement()` polling
  - [x] 9.3 Create a manual snapshot after data seeding
    - Add a second Custom Resource that depends on the data seeding resource
    - Use `redshift.create_cluster_snapshot()` to create snapshot `test-snapshot-001`
    - Tag the snapshot with `Environment=test` and `Project=redshift-backup-manager`
    - Output the snapshot identifier for use in testing
  - [x] 9.4 Add README with deployment and cleanup instructions
    - Document prerequisites (Node.js 20, CDK bootstrapped)
    - Document deploy command (`npx cdk deploy`)
    - Document cleanup command (`npx cdk destroy`)
    - Document cost warning (dc2.large on-demand pricing)
    - List the outputs (cluster endpoint, snapshot ID, Secrets Manager ARN)

- [ ]* 10. Implement frontend application (lower priority)
  - [ ]* 10.1 Set up React project with Cloudscape and auth
    - Initialize React project with TypeScript in `frontend/` using Vite
    - Install `@cloudscape-design/components` and `@cloudscape-design/global-styles`
    - Set up Amplify Auth library for Cognito OIDC integration (token management, login/logout)
    - Create `AppLayout` with SideNavigation (Snapshots, Restore Jobs)
    - Create API client module with JWT token injection and error handling
    - _Requirements: 1.2, 1.3, 1.6, 1.7, 6.1_
  - [ ]* 10.2 Implement SnapshotListPage
    - Create page with Cloudscape Table component showing snapshot list
    - Add TextFilter for cluster_id, Select for snapshot_type, and account selector for cross-account
    - Add Pagination component
    - Wire to GET /snapshots API
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 6.1, 8.2_
  - [ ]* 10.3 Implement TableListPage and RestoreFormModal
    - Create TableListPage with Cloudscape Table showing tables for selected snapshot
    - Add BreadcrumbGroup for navigation (Snapshots > Snapshot ID > Tables)
    - Create RestoreFormModal with Form, FormField, Input, Select for target cluster/database/schema/table
    - Wire table list to GET /snapshots/{snapshotId}/tables API
    - Wire restore form to POST /restore-jobs API
    - Show Flashbar notification on restore success/failure
    - _Requirements: 3.1, 3.2, 4.1, 6.2, 6.3, 6.4_
  - [ ]* 10.4 Implement RestoreJobsPage
    - Create page with Cloudscape Table showing restore jobs
    - Use StatusIndicator for job status display (PENDING=loading, IN_PROGRESS=in-progress, SUCCEEDED=success, FAILED=error)
    - Add Pagination component
    - Implement 30-second auto-refresh for in-progress jobs using setInterval
    - Wire to GET /restore-jobs API
    - _Requirements: 4.3, 4.4, 6.5, 6.6_

- [ ]* 11. Checkpoint - Verify frontend
  - Ensure frontend builds successfully with `npm run build`. Ask the user if questions arise.

- [x] 12. Integration wiring and final verification
  - [x] 12.1 Wire frontend to CDK deployment
    - Add frontend build step to CDK deployment (S3 BucketDeployment with CloudFront invalidation)
    - Configure environment variables for API Gateway URL and Cognito settings via `.env` or build-time injection
    - _Requirements: 7.1_
  - [ ]* 12.2 Write pagination property test
    - **Property 10: Pagination correctness** - For any list of items and page_size, verify page size limits, next_token presence, and complete iteration without duplicates
    - **Validates: Requirements 5.4**
  - [ ]* 12.3 Write cross-account property tests
    - **Property 11: Cross-account role selection** - For any account_id, verify the correct Cross_Account_Role is assumed
    - **Property 12: Cross-account error handling** - For any AssumeRole failure, verify 403 response with descriptive error
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.5**
  - [ ]* 12.4 Write upstream error property test
    - **Property 3: Upstream API error propagation** - For any Redshift API exception, verify 502 response with error_code and error_message
    - **Validates: Requirements 2.6, 4.6**

- [~] 13. Final checkpoint - Ensure all tests pass
  - Run `uv run pytest` for backend tests and `npx projen test` for CDK tests. Ensure all pass. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Property tests use the `hypothesis` library for Python backend
- CDK tests use `aws-cdk-lib/assertions` for infrastructure verification
- Python dependencies managed via `uv` with virtualenv
- CDK project managed via `projen` with `AwsCdkTypeScriptApp`
- Node.js version managed via `nvm` (LTS v20)
- Checkpoints ensure incremental validation at logical boundaries

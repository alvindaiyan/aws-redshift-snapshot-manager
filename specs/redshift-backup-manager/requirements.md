# Requirements Document

## Introduction

Redshift Backup Manager is a web application for managing Amazon Redshift table-level backup and restore operations.

### Problem Statement

The AWS Console provides basic Redshift snapshot management, but it has significant limitations for table-level restore workflows:

- **No table-level browsing within snapshots**: The AWS Console does not allow users to browse individual tables inside a snapshot before restoring. Users must know the exact table name, schema, and database in advance.
- **No restore job tracking**: The AWS Console does not provide a centralized view of ongoing and historical table restore operations. Users must navigate through multiple console pages and CloudWatch logs to track restore progress.
- **No streamlined table restore workflow**: Restoring a specific table from a snapshot in the AWS Console requires multiple steps across different pages, with manual input of source and target parameters. There is no guided workflow.
- **No team-level access control**: The AWS Console uses IAM policies for access, which are not suitable for team-level self-service access with OIDC-based authentication.

This project provides a purpose-built interface that combines snapshot browsing, table discovery, one-click table restore, and centralized job tracking into a single streamlined workflow.

### Solution Overview

The system uses a modular microservice architecture, exposing all functionality through RESTful APIs. Features include browsing Redshift snapshots, viewing table information within snapshots, and restoring specific tables with a guided workflow. The backend uses Python Lambda functions, infrastructure is defined with CDK TypeScript, the frontend is a ReactJS web application using Cloudscape Design System (AWS style), authentication is managed via OIDC + Cognito, and data is stored in DynamoDB. Cross-account management is supported via STS AssumeRole.

## Glossary

- **Snapshot_Service**: Backend service module responsible for querying and managing Redshift snapshots
- **Table_Service**: Backend service module responsible for querying table information within Redshift snapshots
- **Restore_Service**: Backend service module responsible for executing and managing Redshift table restore operations
- **Auth_Service**: Authentication and authorization service based on OIDC + Cognito
- **Restore_Job**: A record of a table restore operation, containing status, timestamps, source, and target information
- **API_Gateway**: Amazon API Gateway serving as the unified entry point for all RESTful APIs
- **Web_UI**: Browser-based frontend user interface built with ReactJS and Cloudscape Design System
- **Cross_Account_Role**: IAM AssumeRole role used for cross-account access to Redshift resources

## Requirements

### Requirement 1: User Authentication Integration

**User Story:** As a user, I want to authenticate through my organization's identity provider via OIDC integration with Cognito, so that I can use existing corporate credentials to access the system.

#### Acceptance Criteria

1. THE Auth_Service SHALL integrate with Amazon Cognito User Pool configured with an OIDC identity provider
2. WHEN a user accesses the Web_UI without a valid session THEN the Auth_Service SHALL initiate the Cognito Hosted UI OAuth 2.0 authorization code flow
3. WHEN Cognito returns an authorization code after successful OIDC authentication THEN the Auth_Service SHALL exchange the code for ID token, access token, and refresh token
4. WHEN a user sends an API request THEN the API_Gateway SHALL validate the Cognito-issued JWT access token using the Cognito User Pool authorizer
5. IF a JWT token is invalid, expired, or missing THEN the API_Gateway SHALL return a 401 status code and reject the request
6. WHEN the access token expires THEN the Web_UI SHALL use the refresh token to obtain a new access token without requiring re-authentication
7. WHEN a user clicks logout THEN the Auth_Service SHALL revoke the tokens and redirect to the Cognito logout endpoint

### Requirement 2: Browse Redshift Snapshots

**User Story:** As a user, I want to browse all available Redshift snapshots, so that I can understand the current backup status and identify the right snapshot for restore.

#### Acceptance Criteria

1. WHEN a user requests the snapshot list THEN the Snapshot_Service SHALL retrieve all snapshots from the AWS Redshift DescribeClusterSnapshots API and return the list
2. WHEN the snapshot list is returned THEN the Snapshot_Service SHALL include each snapshot's identifier, creation time, cluster identifier, status, size, snapshot type (automated/manual), and owner account ID
3. WHEN a user specifies a cluster identifier for filtering THEN the Snapshot_Service SHALL return only snapshots belonging to that cluster
4. WHEN a user specifies a snapshot type filter (automated or manual) THEN the Snapshot_Service SHALL return only snapshots of that type
5. WHEN a user specifies a tag-based filter THEN the Snapshot_Service SHALL return only snapshots matching the specified tag keys and values
6. IF the Redshift API call fails THEN the Snapshot_Service SHALL return an error response with an error description and HTTP status code 502

### Requirement 3: Browse Redshift Tables

**User Story:** As a user, I want to view all tables within a Redshift snapshot, so that I can identify the specific table to restore.

#### Acceptance Criteria

1. WHEN a user specifies a snapshot identifier and requests the table list THEN the Table_Service SHALL return a hierarchical list of all databases and tables in that snapshot
2. WHEN the table list is returned THEN the Table_Service SHALL include each table's schema name, table name, and database name
3. IF the specified snapshot identifier does not exist THEN the Table_Service SHALL return a 404 status code and a descriptive error message

### Requirement 4: Restore Redshift Tables

**User Story:** As a user, I want to restore a specific table from a snapshot to a target cluster, so that I can recover data after data loss or when a rollback is needed.

#### Acceptance Criteria

1. WHEN a user submits a table restore request (containing source snapshot identifier, source database, source schema, source table name, target cluster, target database, target schema, target table name) THEN the Restore_Service SHALL call the Redshift restore-table-from-cluster-snapshot API and create a Restore_Job record
2. WHEN a Restore_Job is created successfully THEN the Restore_Service SHALL persist the job information to DynamoDB and return the job ID
3. WHEN a user queries a Restore_Job status THEN the Restore_Service SHALL retrieve the job record from DynamoDB and sync the latest status from the Redshift API before returning
4. WHEN a user requests the restore job list THEN the Restore_Service SHALL return all Restore_Job records from DynamoDB sorted by creation time in descending order
5. IF the restore request parameters are incomplete or malformed THEN the Restore_Service SHALL return a 400 status code with specific parameter validation error messages
6. IF the Redshift restore API call fails THEN the Restore_Service SHALL mark the Restore_Job status as failed, record the error information, and return a 502 status code

### Requirement 5: RESTful API Design

**User Story:** As a developer, I want all functionality exposed through standard RESTful APIs with OIDC-based authentication, so that the frontend and other systems can integrate easily with consistent security.

#### Acceptance Criteria

1. THE API_Gateway SHALL use a unified JSON request and response format for all API endpoints
2. THE API_Gateway SHALL use the Cognito User Pool authorizer (as defined in Requirement 1) as the primary authentication and authorization mechanism for all API endpoints
3. WHEN an API request is received THEN the API_Gateway SHALL validate the Cognito-issued JWT access token from the Authorization header before routing to the backend Lambda function
4. WHEN an API returns list data THEN the API_Gateway SHALL support pagination parameters (page_size and next_token)
5. WHEN an API processes a request successfully THEN the API_Gateway SHALL return standard HTTP status codes (200 for success, 201 for creation)
6. IF an API request processing fails THEN the API_Gateway SHALL return a JSON error response containing error_code and error_message fields

### Requirement 6: Web User Interface

**User Story:** As a user, I want to operate all backup and restore functionality through an intuitive web interface built with AWS Cloudscape Design System, so that I can complete operations in a familiar AWS-style experience without using the command line.

#### Acceptance Criteria

1. WHEN a user logs in and accesses the Web_UI THEN the Web_UI SHALL display the snapshot list as the default page using Cloudscape Table component
2. WHEN a user selects a snapshot THEN the Web_UI SHALL display the table list within that snapshot in a hierarchical view
3. WHEN a user selects a table and clicks the restore button THEN the Web_UI SHALL display a restore configuration form using Cloudscape Form components with target cluster, database, schema, and table name input fields
4. WHEN a user submits the restore form THEN the Web_UI SHALL call the restore API and display the operation result using Cloudscape Flashbar notifications
5. WHEN a user navigates to the restore jobs page THEN the Web_UI SHALL display a list of all restore jobs and their current status using Cloudscape StatusIndicator
6. WHILE a restore job is in progress THEN the Web_UI SHALL automatically refresh the job status every 30 seconds

### Requirement 7: Infrastructure as Code

**User Story:** As a developer, I want all infrastructure defined through CDK TypeScript, so that deployments are repeatable and version-controlled.

#### Acceptance Criteria

1. THE CDK project SHALL use a modular Stack structure, defining authentication, API, Lambda functions, and frontend resources in separate Constructs
2. THE CDK project SHALL define a Cognito User Pool and Identity Pool for user authentication
3. THE CDK project SHALL define an API Gateway REST API integrated with a Cognito Authorizer
4. THE CDK project SHALL define independent Lambda functions for each microservice (Snapshot, Table, Restore)
5. THE CDK project SHALL define a DynamoDB table for storing Restore_Job records
6. THE CDK project SHALL configure least-privilege IAM roles for Lambda functions

### Requirement 8: Cross-Account Management

**User Story:** As a user, I want to manage Redshift snapshots and restore operations across multiple AWS accounts, so that I can manage cross-account resources from a unified interface.

#### Acceptance Criteria

1. THE Snapshot_Service SHALL support accessing Redshift snapshots in configured target accounts via STS AssumeRole
2. WHEN a user selects a target account THEN the Snapshot_Service SHALL use the corresponding Cross_Account_Role to retrieve the snapshot list for that account
3. WHEN a user initiates a cross-account table restore THEN the Restore_Service SHALL use the target account's Cross_Account_Role to execute the restore operation
4. THE CDK project SHALL define the IAM roles and trust policies required for cross-account access
5. IF an AssumeRole call fails THEN the relevant service SHALL return a 403 status code and a descriptive error message explaining the cross-account access failure

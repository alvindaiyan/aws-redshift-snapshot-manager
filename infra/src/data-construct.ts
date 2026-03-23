import { Construct } from 'constructs';
import { RemovalPolicy } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';

export interface DataConstructProps {
  /**
   * Removal policy for the DynamoDB table. Defaults to RETAIN.
   */
  readonly removalPolicy?: RemovalPolicy;
}

export class DataConstruct extends Construct {
  public readonly restoreJobsTable: dynamodb.Table;
  public readonly snapshotTablesTable: dynamodb.Table;

  constructor(scope: Construct, id: string, props?: DataConstructProps) {
    super(scope, id);

    // RestoreJobs DynamoDB table
    this.restoreJobsTable = new dynamodb.Table(this, 'RestoreJobsTable', {
      partitionKey: { name: 'job_id', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'created_at', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: props?.removalPolicy ?? RemovalPolicy.RETAIN,
    });

    // GSI: StatusIndex - query jobs by status, sorted by created_at
    this.restoreJobsTable.addGlobalSecondaryIndex({
      indexName: 'StatusIndex',
      partitionKey: { name: 'status', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'created_at', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // SnapshotTables DynamoDB table — caches table lists captured at snapshot creation time
    this.snapshotTablesTable = new dynamodb.Table(this, 'SnapshotTablesTable', {
      partitionKey: { name: 'snapshot_id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: props?.removalPolicy ?? RemovalPolicy.RETAIN,
    });
  }
}

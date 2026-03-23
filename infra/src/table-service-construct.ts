import { Duration } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import * as path from 'path';

export interface TableServiceConstructProps {
  readonly snapshotTablesTable?: dynamodb.Table;
}

export class TableServiceConstruct extends Construct {
  public readonly handler: lambda.Function;

  constructor(scope: Construct, id: string, props?: TableServiceConstructProps) {
    super(scope, id);

    this.handler = new lambda.Function(this, 'TableFunction', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'table_handler.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../backend'), {
        bundling: {
          image: lambda.Runtime.PYTHON_3_12.bundlingImage,
          command: [
            'bash', '-c',
            'cp -r /asset-input/table/* /asset-output/ && cp -r /asset-input/common /asset-output/common',
          ],
        },
        exclude: ['**/__pycache__'],
      }),
      timeout: Duration.seconds(60),
      memorySize: 256,
      description: 'Table service - lists tables within a Redshift snapshot',
    });

    this.handler.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['redshift:DescribeClusterSnapshots'],
      resources: ['*'],
    }));

    this.handler.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [
        'redshift-data:ExecuteStatement',
        'redshift-data:GetStatementResult',
        'redshift-data:DescribeStatement',
      ],
      resources: ['*'],
    }));

    this.handler.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [
        'redshift:GetClusterCredentialsWithIAM',
      ],
      resources: ['*'],
    }));

    // Grant read access to SnapshotTables DynamoDB cache
    if (props?.snapshotTablesTable) {
      props.snapshotTablesTable.grantReadData(this.handler);
      this.handler.addEnvironment('SNAPSHOT_TABLES_TABLE', props.snapshotTablesTable.tableName);
    }
  }
}

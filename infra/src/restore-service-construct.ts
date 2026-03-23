import { Duration } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import * as path from 'path';

export interface RestoreServiceConstructProps {
  /**
   * The DynamoDB table used to store restore job records.
   */
  readonly restoreJobsTable: dynamodb.Table;
}

export class RestoreServiceConstruct extends Construct {
  public readonly handler: lambda.Function;

  constructor(scope: Construct, id: string, props: RestoreServiceConstructProps) {
    super(scope, id);

    this.handler = new lambda.Function(this, 'RestoreFunction', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'restore_handler.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../backend'), {
        bundling: {
          image: lambda.Runtime.PYTHON_3_12.bundlingImage,
          command: [
            'bash', '-c',
            'cp -r /asset-input/restore/* /asset-output/ && cp -r /asset-input/common /asset-output/common',
          ],
        },
        exclude: ['**/__pycache__'],
      }),
      timeout: Duration.seconds(30),
      memorySize: 256,
      description: 'Restore service - manages Redshift table restore jobs',
      environment: {
        RESTORE_JOBS_TABLE: props.restoreJobsTable.tableName,
      },
    });

    // Redshift restore and status permissions
    this.handler.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [
        'redshift:RestoreTableFromClusterSnapshot',
        'redshift:DescribeTableRestoreStatus',
      ],
      resources: ['*'],
    }));

    // DynamoDB permissions scoped to the restore jobs table
    props.restoreJobsTable.grant(this.handler, 'dynamodb:PutItem', 'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:UpdateItem');

    // STS AssumeRole for cross-account restore
    this.handler.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['sts:AssumeRole'],
      resources: ['*'],
    }));
  }
}

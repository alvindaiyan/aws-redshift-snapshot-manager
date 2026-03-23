import { Duration } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import * as path from 'path';

export interface CatalogServiceConstructProps {
  readonly snapshotTablesTable: dynamodb.Table;
}

export class CatalogServiceConstruct extends Construct {
  public readonly handler: lambda.Function;

  constructor(scope: Construct, id: string, props: CatalogServiceConstructProps) {
    super(scope, id);

    this.handler = new lambda.Function(this, 'CatalogFunction', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'catalog_handler.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../backend'), {
        bundling: {
          image: lambda.Runtime.PYTHON_3_12.bundlingImage,
          command: [
            'bash', '-c',
            'cp -r /asset-input/catalog/* /asset-output/ && cp -r /asset-input/common /asset-output/common',
          ],
        },
        exclude: ['**/__pycache__'],
      }),
      timeout: Duration.seconds(120),
      memorySize: 256,
      description: 'Catalog service - captures table list when a snapshot is created',
      environment: {
        SNAPSHOT_TABLES_TABLE: props.snapshotTablesTable.tableName,
      },
    });

    // DynamoDB write access
    props.snapshotTablesTable.grantWriteData(this.handler);

    // Redshift Data API permissions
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
      actions: ['redshift:GetClusterCredentialsWithIAM'],
      resources: ['*'],
    }));

    // EventBridge rule: Redshift snapshot creation completed
    const rule = new events.Rule(this, 'SnapshotCreatedRule', {
      description: 'Triggers catalog Lambda when a Redshift snapshot is created',
      eventPattern: {
        source: ['aws.redshift'],
        detailType: ['AWS API Call via CloudTrail'],
        detail: {
          eventName: ['CreateClusterSnapshot'],
        },
      },
    });

    rule.addTarget(new targets.LambdaFunction(this.handler));
  }
}

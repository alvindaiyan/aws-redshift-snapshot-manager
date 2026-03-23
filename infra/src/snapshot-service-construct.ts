import { Duration } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import * as path from 'path';

export class SnapshotServiceConstruct extends Construct {
  public readonly handler: lambda.Function;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    this.handler = new lambda.Function(this, 'SnapshotFunction', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'snapshot_handler.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../backend'), {
        bundling: {
          image: lambda.Runtime.PYTHON_3_12.bundlingImage,
          command: [
            'bash', '-c',
            'cp -r /asset-input/snapshot/* /asset-output/ && cp -r /asset-input/common /asset-output/common',
          ],
        },
        exclude: ['**/__pycache__'],
      }),
      timeout: Duration.seconds(30),
      memorySize: 256,
      description: 'Snapshot service - lists Redshift snapshots with optional filters',
    });

    this.handler.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['redshift:DescribeClusterSnapshots'],
      resources: ['*'],
    }));

    this.handler.addToRolePolicy(new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['sts:AssumeRole'],
      resources: ['*'],
    }));
  }
}

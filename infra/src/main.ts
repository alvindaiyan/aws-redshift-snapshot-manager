import { App, CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { ApiConstruct } from './api-construct';
import { AuthConstruct } from './auth-construct';
import { CatalogServiceConstruct } from './catalog-service-construct';
import { DataConstruct } from './data-construct';
import { FrontendConstruct } from './frontend-construct';
import { RestoreServiceConstruct } from './restore-service-construct';
import { SnapshotServiceConstruct } from './snapshot-service-construct';
import { TableServiceConstruct } from './table-service-construct';

export class MyStack extends Stack {
  public readonly auth: AuthConstruct;
  public readonly data: DataConstruct;
  public readonly snapshotService: SnapshotServiceConstruct;
  public readonly tableService: TableServiceConstruct;
  public readonly restoreService: RestoreServiceConstruct;
  public readonly catalogService: CatalogServiceConstruct;
  public readonly api: ApiConstruct;
  public readonly frontend: FrontendConstruct;

  constructor(scope: Construct, id: string, props: StackProps = {}) {
    super(scope, id, props);

    const domainPrefix = this.node.tryGetContext('domainPrefix') ?? 'redshift-backup-mgr';
    const crossAccountRoleArns: string = this.node.tryGetContext('crossAccountRoleArns') ?? '';

    // Auth — Cognito native user pool (no external OIDC required)
    // Callback/logout URLs include both localhost (dev) and CloudFront (prod).
    // The actual CloudFront URL isn't known until after deploy, so we add a
    // wildcard https://*.cloudfront.net pattern plus localhost.
    const cloudfrontUrl = this.node.tryGetContext('cloudfrontUrl') ?? '';
    const callbackUrls = [
      'http://localhost:5173/callback',
      ...(cloudfrontUrl ? [`${cloudfrontUrl}/callback`] : []),
    ];
    const logoutUrls = [
      'http://localhost:5173/',
      ...(cloudfrontUrl ? [`${cloudfrontUrl}/`] : []),
    ];

    this.auth = new AuthConstruct(this, 'Auth', {
      domainPrefix,
      callbackUrls,
      logoutUrls,
    });

    this.data = new DataConstruct(this, 'Data');

    this.snapshotService = new SnapshotServiceConstruct(this, 'SnapshotService');
    this.tableService = new TableServiceConstruct(this, 'TableService', {
      snapshotTablesTable: this.data.snapshotTablesTable,
    });
    this.restoreService = new RestoreServiceConstruct(this, 'RestoreService', {
      restoreJobsTable: this.data.restoreJobsTable,
    });
    this.catalogService = new CatalogServiceConstruct(this, 'CatalogService', {
      snapshotTablesTable: this.data.snapshotTablesTable,
    });

    if (crossAccountRoleArns) {
      this.snapshotService.handler.addEnvironment('CROSS_ACCOUNT_ROLE_ARNS', crossAccountRoleArns);
      this.restoreService.handler.addEnvironment('CROSS_ACCOUNT_ROLE_ARNS', crossAccountRoleArns);
    }

    this.api = new ApiConstruct(this, 'Api', {
      userPool: this.auth.userPool,
      snapshotHandler: this.snapshotService.handler,
      tableHandler: this.tableService.handler,
      restoreHandler: this.restoreService.handler,
    });

    const frontendBuildPath = this.node.tryGetContext('frontendBuildPath') ?? '../frontend/dist';
    const cognitoDomain = `${domainPrefix}.auth.${this.region}.amazoncognito.com`;

    this.frontend = new FrontendConstruct(this, 'Frontend', {
      frontendBuildPath,
      apiUrl: this.api.api.url,
      userPoolId: this.auth.userPool.userPoolId,
      userPoolClientId: this.auth.userPoolClient.userPoolClientId,
      cognitoDomain,
    });

    // --- Outputs ---
    new CfnOutput(this, 'ApiUrl', { value: this.api.api.url });
    new CfnOutput(this, 'CloudFrontUrl', {
      value: `https://${this.frontend.distribution.distributionDomainName}`,
    });
    new CfnOutput(this, 'UserPoolId', { value: this.auth.userPool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: this.auth.userPoolClient.userPoolClientId });
    new CfnOutput(this, 'CognitoDomain', { value: cognitoDomain });
    new CfnOutput(this, 'FrontendBucketName', { value: this.frontend.bucket.bucketName });
  }
}

const devEnv = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION,
};

const app = new App();
new MyStack(app, 'redshift-backup-manager-dev', { env: devEnv });
app.synth();

import { Construct } from 'constructs';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';

export interface ApiConstructProps {
  readonly userPool: cognito.UserPool;
  readonly snapshotHandler: lambda.Function;
  readonly tableHandler: lambda.Function;
  readonly restoreHandler: lambda.Function;
}

export class ApiConstruct extends Construct {
  public readonly api: apigateway.RestApi;

  constructor(scope: Construct, id: string, props: ApiConstructProps) {
    super(scope, id);

    this.api = new apigateway.RestApi(this, 'RedshiftBackupApi', {
      restApiName: 'Redshift Backup Manager API',
      description: 'API for Redshift table-level backup and restore management',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    const authorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'CognitoAuthorizer', {
      cognitoUserPools: [props.userPool],
      identitySource: 'method.request.header.Authorization',
    });

    const authMethodOptions: apigateway.MethodOptions = {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    };

    const snapshots = this.api.root.addResource('snapshots');
    snapshots.addMethod('GET', new apigateway.LambdaIntegration(props.snapshotHandler), authMethodOptions);

    const snapshotId = snapshots.addResource('{snapshotId}');
    const tables = snapshotId.addResource('tables');
    tables.addMethod('GET', new apigateway.LambdaIntegration(props.tableHandler), authMethodOptions);

    const restoreJobs = this.api.root.addResource('restore-jobs');
    restoreJobs.addMethod('POST', new apigateway.LambdaIntegration(props.restoreHandler), authMethodOptions);
    restoreJobs.addMethod('GET', new apigateway.LambdaIntegration(props.restoreHandler), authMethodOptions);

    const jobId = restoreJobs.addResource('{jobId}');
    jobId.addMethod('GET', new apigateway.LambdaIntegration(props.restoreHandler), authMethodOptions);
  }
}

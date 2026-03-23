import { CfnOutput, RemovalPolicy } from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { Construct } from 'constructs';
import * as fs from 'fs';
import * as path from 'path';

export interface FrontendConstructProps {
  /**
   * Path to the built frontend assets directory (e.g. '../frontend/dist').
   * If provided and the directory exists, a BucketDeployment will be created.
   * If omitted or the directory doesn't exist, deployment is skipped.
   */
  readonly frontendBuildPath?: string;

  /**
   * API Gateway URL for the backend. Emitted as a CfnOutput so the frontend
   * build can pick it up.
   */
  readonly apiUrl?: string;

  /**
   * Cognito User Pool ID.
   */
  readonly userPoolId?: string;

  /**
   * Cognito User Pool App Client ID.
   */
  readonly userPoolClientId?: string;

  /**
   * Cognito hosted UI domain (full domain, e.g. 'my-prefix.auth.us-east-1.amazoncognito.com').
   */
  readonly cognitoDomain?: string;
}

export class FrontendConstruct extends Construct {
  public readonly bucket: s3.Bucket;
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: FrontendConstructProps = {}) {
    super(scope, id);

    // S3 bucket for hosting the React SPA — block all public access
    this.bucket = new s3.Bucket(this, 'WebBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // CloudFront distribution with OAI for secure S3 access
    this.distribution = new cloudfront.Distribution(this, 'Distribution', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessIdentity(this.bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      defaultRootObject: 'index.html',
      // SPA routing: redirect 403/404 to index.html so client-side routing works
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
      ],
    });

    // Conditionally deploy frontend assets if the build directory exists
    const buildPath = props.frontendBuildPath;
    if (buildPath && fs.existsSync(path.resolve(buildPath))) {
      new s3deploy.BucketDeployment(this, 'DeployFrontend', {
        sources: [s3deploy.Source.asset(buildPath)],
        destinationBucket: this.bucket,
        distribution: this.distribution,
        distributionPaths: ['/*'],
      });
    }

    // Emit frontend configuration as CfnOutputs so the frontend build can consume them
    if (props.apiUrl) {
      new CfnOutput(this, 'FrontendConfigApiUrl', {
        value: props.apiUrl,
        description: 'API Gateway URL for frontend configuration',
      });
    }
    if (props.userPoolId) {
      new CfnOutput(this, 'FrontendConfigUserPoolId', {
        value: props.userPoolId,
        description: 'Cognito User Pool ID for frontend configuration',
      });
    }
    if (props.userPoolClientId) {
      new CfnOutput(this, 'FrontendConfigUserPoolClientId', {
        value: props.userPoolClientId,
        description: 'Cognito App Client ID for frontend configuration',
      });
    }
    if (props.cognitoDomain) {
      new CfnOutput(this, 'FrontendConfigCognitoDomain', {
        value: props.cognitoDomain,
        description: 'Cognito hosted UI domain for frontend configuration',
      });
    }
  }
}

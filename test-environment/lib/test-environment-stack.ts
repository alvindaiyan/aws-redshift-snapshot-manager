import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as redshift from 'aws-cdk-lib/aws-redshift';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cr from 'aws-cdk-lib/custom-resources';
import * as path from 'path';
import { Construct } from 'constructs';

export class TestEnvironmentStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // VPC with 2 AZs, public and private subnets
    const vpc = new ec2.Vpc(this, 'TestVpc', {
      maxAzs: 2,
      natGateways: 1,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24,
        },
        {
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
          cidrMask: 24,
        },
      ],
    });

    // Security group allowing inbound TCP 5439 from VPC CIDR
    const clusterSecurityGroup = new ec2.SecurityGroup(this, 'RedshiftSecurityGroup', {
      vpc,
      description: 'Security group for Redshift test cluster',
      allowAllOutbound: true,
    });
    clusterSecurityGroup.addIngressRule(
      ec2.Peer.ipv4(vpc.vpcCidrBlock),
      ec2.Port.tcp(5439),
      'Allow Redshift access from within VPC',
    );

    // Redshift subnet group using private subnets
    const subnetGroup = new redshift.CfnClusterSubnetGroup(this, 'RedshiftSubnetGroup', {
      description: 'Subnet group for Redshift test cluster',
      subnetIds: vpc.selectSubnets({ subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS }).subnetIds,
    });

    // Admin credentials in Secrets Manager
    const adminSecret = new secretsmanager.Secret(this, 'RedshiftAdminSecret', {
      description: 'Admin credentials for Redshift test cluster',
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: 'admin' }),
        generateStringKey: 'password',
        excludePunctuation: true,
        passwordLength: 32,
      },
    });

    // Redshift cluster: single-node ra3.xlplus (dc2.large not available in all regions)
    const cluster = new redshift.CfnCluster(this, 'TestCluster', {
      clusterType: 'single-node',
      nodeType: 'ra3.xlplus',
      dbName: 'dev',
      masterUsername: 'admin',
      masterUserPassword: adminSecret.secretValueFromJson('password').unsafeUnwrap(),
      clusterSubnetGroupName: subnetGroup.ref,
      vpcSecurityGroupIds: [clusterSecurityGroup.securityGroupId],
      publiclyAccessible: false,
    });

    // Ensure cluster is created after subnet group
    cluster.addDependency(subnetGroup);

    // Cluster identifier for use in Custom Resources
    const clusterIdentifier = cluster.ref;

    // --- Sample Data Seeding Custom Resource ---

    // Lambda function to seed sample data via Redshift Data API
    const seedDataFn = new lambda.Function(this, 'SeedDataFunction', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', 'lambda', 'seed-data')),
      timeout: cdk.Duration.minutes(5),
      memorySize: 256,
      description: 'Seeds sample data into Redshift test cluster',
    });

    // Grant the Lambda permissions for Redshift Data API and GetClusterCredentials
    seedDataFn.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        'redshift-data:ExecuteStatement',
        'redshift-data:DescribeStatement',
      ],
      resources: ['*'],
    }));

    seedDataFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['redshift:GetClusterCredentials'],
      resources: [
        `arn:aws:redshift:${this.region}:${this.account}:dbuser:*/*`,
        `arn:aws:redshift:${this.region}:${this.account}:dbname:*/*`,
      ],
    }));

    // Custom Resource Provider
    const seedDataProvider = new cr.Provider(this, 'SeedDataProvider', {
      onEventHandler: seedDataFn,
    });

    // Custom Resource that triggers data seeding after cluster creation
    const seedDataResource = new cdk.CustomResource(this, 'SeedDataResource', {
      serviceToken: seedDataProvider.serviceToken,
      properties: {
        ClusterIdentifier: clusterIdentifier,
        DatabaseName: 'dev',
        DbUser: 'admin',
      },
    });

    // Ensure seeding runs after the cluster is fully created
    seedDataResource.node.addDependency(cluster);

    // --- Manual Snapshot Custom Resource ---

    // Lambda function to create a manual snapshot after data seeding
    const createSnapshotFn = new lambda.Function(this, 'CreateSnapshotFunction', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', 'lambda', 'create-snapshot')),
      timeout: cdk.Duration.minutes(15),
      memorySize: 256,
      description: 'Creates a manual Redshift snapshot after data seeding',
    });

    // Grant the Lambda permissions for Redshift snapshot operations
    createSnapshotFn.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        'redshift:CreateClusterSnapshot',
        'redshift:DescribeClusterSnapshots',
        'redshift:DeleteClusterSnapshot',
        'redshift:CreateTags',
      ],
      resources: ['*'],
    }));

    // Custom Resource Provider for snapshot creation
    const createSnapshotProvider = new cr.Provider(this, 'CreateSnapshotProvider', {
      onEventHandler: createSnapshotFn,
    });

    // Custom Resource that creates a snapshot after data seeding completes
    const createSnapshotResource = new cdk.CustomResource(this, 'CreateSnapshotResource', {
      serviceToken: createSnapshotProvider.serviceToken,
      properties: {
        ClusterIdentifier: clusterIdentifier,
      },
    });

    // Ensure snapshot is created after data seeding completes
    createSnapshotResource.node.addDependency(seedDataResource);

    // Outputs
    new cdk.CfnOutput(this, 'SnapshotIdentifier', {
      value: 'test-snapshot-001',
      description: 'Manual snapshot identifier for testing',
    });

    new cdk.CfnOutput(this, 'ClusterEndpoint', {
      value: cluster.attrEndpointAddress,
      description: 'Redshift cluster endpoint address',
    });

    new cdk.CfnOutput(this, 'ClusterIdentifier', {
      value: clusterIdentifier,
      description: 'Redshift cluster identifier',
    });

    new cdk.CfnOutput(this, 'DatabaseName', {
      value: 'dev',
      description: 'Default database name',
    });

    new cdk.CfnOutput(this, 'AdminSecretArn', {
      value: adminSecret.secretArn,
      description: 'Secrets Manager ARN for admin credentials',
    });
  }
}

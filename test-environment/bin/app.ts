#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { TestEnvironmentStack } from '../lib/test-environment-stack';

const app = new cdk.App();
new TestEnvironmentStack(app, 'RedshiftTestEnvironment', {
  description: 'Redshift test environment for Redshift Backup Manager development',
});

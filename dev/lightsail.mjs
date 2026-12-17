import { gzipSync, gunzipSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const files = ['cloud', 'lock-args', 'channels', 'contest-channels', 'settler'].map((n) => n + '.mjs');
const bundle = Object.fromEntries(files.map((n) => [n, read(n)]));
const encoded = gzipSync(JSON.stringify(bundle), { level: 9 }).toString('base64');
assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(encoded, 'base64'))), bundle);
const script = read('provision.sh').replace('__PAYLOAD__', encoded);
assert(script.startsWith('#!/bin/bash\n'));
assert(!script.includes('PRIVATE KEY'));
assert(Buffer.byteLength(script) + 2048 < 16384, 'Launch script is too long');
const [before, after] = script.split('__STACK_SIGNAL__');
assert(before && after);
const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description:
    'FanRelay private devnet. One isolated Linux Lightsail micro server, no mainnet and no public application ports.',
  Resources: {
    Signal: { Type: 'AWS::CloudFormation::WaitConditionHandle' },
    TestStation: {
      Type: 'AWS::Lightsail::Instance',
      Properties: {
        InstanceName: 'fanrelay-fiber-devnet',
        AvailabilityZone: 'eu-central-1a',
        BlueprintId: 'ubuntu_24_04',
        BundleId: 'micro_3_0',
        Networking: {
          Ports: [
            {
              FromPort: 22,
              ToPort: 22,
              Protocol: 'tcp',
              Cidrs: [],
              Ipv6Cidrs: [],
              CidrListAliases: ['lightsail-connect'],
            },
          ],
        },
        Tags: [{ Key: 'Project', Value: 'FanRelay-Nervos' }],
        UserData: { 'Fn::Join': ['', [before, { Ref: 'Signal' }, after]] },
      },
    },
    ChannelsReady: {
      Type: 'AWS::CloudFormation::WaitCondition',
      DependsOn: 'TestStation',
      Properties: { Handle: { Ref: 'Signal' }, Timeout: '1050', Count: 1 },
    },
  },
  Outputs: {
    StationPublicIdentity: {
      Description: 'Public verification key, slot and genesis, base64 JSON',
      Value: { 'Fn::GetAtt': ['ChannelsReady', 'Data'] },
    },
  },
};
mkdirSync('outputs', { recursive: true });
writeFileSync('outputs/fanrelay-fiber-lightsail.json', JSON.stringify(template, null, 2) + '\n');
console.log(
  'Prepared Lightsail template. Launch script bytes before signaling URL:',
  Buffer.byteLength(script)
);

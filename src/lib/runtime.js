import os from 'node:os';
import config from '../config.js';

// Information about where the app is running. Students use the /system page
// to see which EC2 instance / ECS task served a request behind a load balancer.

const startedAt = new Date();

export function serverInfo() {
  return {
    hostname: os.hostname(),
    appVersion: config.appVersion,
    nodeEnv: config.nodeEnv,
    nodeVersion: process.version,
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    pid: process.pid,
    port: config.port,
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    cpus: os.cpus().length,
    totalMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
    loadAverage: os.loadavg().map((n) => n.toFixed(2)).join(' / '),
  };
}

const IMDS = 'http://169.254.169.254/latest';
const CACHE_MS = 5 * 60 * 1000;
let cache = { at: 0, value: null };

async function fetchText(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(400) });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.text();
}

// EC2 Instance Metadata Service v2 (token based).
async function ec2Metadata() {
  const token = await fetchText(`${IMDS}/api/token`, {
    method: 'PUT',
    headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '300' },
  });
  const get = (p) =>
    fetchText(`${IMDS}/meta-data/${p}`, { headers: { 'X-aws-ec2-metadata-token': token } }).catch(() => null);
  const [instanceId, instanceType, availabilityZone, privateIp, amiId] = await Promise.all([
    get('instance-id'), get('instance-type'), get('placement/availability-zone'), get('local-ipv4'), get('ami-id'),
  ]);
  return {
    source: 'EC2 instance metadata (IMDSv2)',
    'Instance ID': instanceId,
    'Instance type': instanceType,
    'Availability zone': availabilityZone,
    'Private IP': privateIp,
    'AMI ID': amiId,
  };
}

// ECS (Fargate or EC2 launch type) exposes task metadata via an env var.
async function ecsMetadata() {
  const base = process.env.ECS_CONTAINER_METADATA_URI_V4;
  const task = JSON.parse(await fetchText(`${base}/task`));
  return {
    source: 'ECS task metadata (v4)',
    Cluster: task.Cluster,
    'Task ARN': task.TaskARN,
    'Task family': `${task.Family}:${task.Revision}`,
    'Launch type': task.LaunchType,
    'Availability zone': task.AvailabilityZone,
  };
}

export async function awsMetadata() {
  if (!config.awsMetadata) return null;
  if (Date.now() - cache.at < CACHE_MS) return cache.value;
  let value = null;
  try {
    value = process.env.ECS_CONTAINER_METADATA_URI_V4 ? await ecsMetadata() : await ec2Metadata();
  } catch {
    value = null; // not on AWS (or IMDS blocked) – that's fine
  }
  cache = { at: Date.now(), value };
  return value;
}

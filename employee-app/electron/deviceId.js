const { execSync } = require('node:child_process');
const crypto = require('node:crypto');
const os = require('node:os');

function getWindowsMachineGuid() {
  if (process.platform !== 'win32') {
    return null;
  }
  try {
    const out = execSync(
      'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
      { encoding: 'utf8', timeout: 2000, windowsHide: true }
    );
    const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  } catch {
    // Fall back to hostname/MAC hash
  }
  return null;
}

function getLocalIpv4List() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(ifaces)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item.family === 'IPv4' && !item.internal && item.address) {
        if (!ips.includes(item.address)) {
          ips.push(item.address);
        }
      }
    }
  }
  return ips;
}

function getDeviceIdentity() {
  const hostname = os.hostname() || 'UNKNOWN-PC';
  const guid = getWindowsMachineGuid();
  let seed = guid;
  if (!seed) {
    const ifaces = os.networkInterfaces();
    const macs = [];
    for (const list of Object.values(ifaces)) {
      for (const item of list || []) {
        if (item.mac && item.mac !== '00:00:00:00:00:00') {
          macs.push(item.mac);
        }
      }
    }
    seed = `${hostname}|${os.platform()}|${os.arch()}|${macs.sort().join(',')}`;
  }
  const digest = crypto.createHash('sha256').update(seed, 'utf8').digest('hex').slice(0, 12).toUpperCase();
  const ipv4List = getLocalIpv4List();
  return {
    pc_id: `PC-${digest}`,
    hostname,
    ipv4_list: ipv4List,
    primary_ip: ipv4List[0] || '127.0.0.1',
  };
}

module.exports = {
  getDeviceIdentity,
  getLocalIpv4List,
};

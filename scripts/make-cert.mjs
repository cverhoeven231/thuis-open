#!/usr/bin/env node
/**
 * HTTPS for Thuis on the home network, without accounts or internet:
 *   npm run cert -- --ip 192.168.1.20      (your Home Assistant machine's IPv4 address)
 *
 * Makes (once) a small certificate authority that may only vouch for the
 * Home Assistant name and the home network (X.509 name constraints), so its key
 * can't be used to impersonate any other website, and signs a server certificate
 * for Thuis with it. Running it again reuses the authority and only renews the
 * server certificate, so devices that trust the authority keep working.
 *
 * Output in ~/.thuis (override with THUIS_CA_DIR), never in the repository:
 *   ca/ca.key, ca/ca.crt      the authority; keep the key private
 *   out/thuis.crt, thuis.key  copy both to /ssl on Home Assistant
 *   out/Thuis-CA.cer          install on the iPad and iPhone (AirDrop)
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const values = (name) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] ? [args[i + 1]] : []));
const host = values('host')[0] ?? 'homeassistant.local';
const ips = values('ip');
// Apple accepts at most 825 days for certificates from an authority you install yourself.
const DAYS = 820;

for (const ip of ips) {
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
    console.error(`Not an IPv4 address: ${ip}`);
    process.exit(1);
  }
}
if (!/^[a-z0-9.-]+$/i.test(host)) {
  console.error(`Not a host name: ${host}`);
  process.exit(1);
}

const root = process.env.THUIS_CA_DIR ?? join(homedir(), '.thuis');
const caDir = join(root, 'ca');
const outDir = join(root, 'out');
mkdirSync(caDir, { recursive: true, mode: 0o700 });
mkdirSync(outDir, { recursive: true, mode: 0o700 });
chmodSync(caDir, 0o700);

const tmp = mkdtempSync(join(tmpdir(), 'thuis-cert-'));
function openssl(...params) {
  const res = spawnSync('openssl', params, { encoding: 'utf8' });
  if (res.status !== 0) {
    console.error(res.stderr || res.error?.message);
    rmSync(tmp, { recursive: true, force: true });
    process.exit(1);
  }
  return res.stdout;
}
const file = (name, content) => {
  const p = join(tmp, name);
  writeFileSync(p, content);
  return p;
};

const caKey = join(caDir, 'ca.key');
const caCrt = join(caDir, 'ca.crt');
if (!existsSync(caKey) || !existsSync(caCrt)) {
  // The /24 of each address given, so a new DHCP address at home still fits.
  const subnets = [...new Set(ips.map((ip) => ip.split('.').slice(0, 3).join('.') + '.0/255.255.255.0'))];
  const permitted = [`permitted;DNS:${host}`, ...subnets.map((s) => `permitted;IP:${s}`)].join(',');
  const config = file(
    'ca.cnf',
    `[req]
distinguished_name = dn
prompt = no
x509_extensions = v3_ca
[dn]
CN = Thuis lokaal (${host})
O = Thuis
[v3_ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
nameConstraints = critical, ${permitted}
subjectKeyIdentifier = hash
`,
  );
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', caKey);
  chmodSync(caKey, 0o600);
  openssl('req', '-x509', '-new', '-key', caKey, '-sha256', '-days', '3650', '-config', config, '-out', caCrt);
  console.log(`✓ New certificate authority in ${caDir} (only for ${host}${subnets.length ? ` and ${subnets.join(', ')}` : ''})`);
} else {
  console.log(`✓ Using the existing certificate authority in ${caDir}`);
}

const key = join(outDir, 'thuis.key');
const crt = join(outDir, 'thuis.crt');
const csr = join(tmp, 'thuis.csr');
const san = [`DNS:${host}`, ...ips.map((ip) => `IP:${ip}`)].join(',');
const ext = file(
  'leaf.cnf',
  `[v3]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = ${san}
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
`,
);
openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', key);
chmodSync(key, 0o600);
openssl('req', '-new', '-key', key, '-subj', `/CN=${host}`, '-out', csr);
openssl('x509', '-req', '-in', csr, '-CA', caCrt, '-CAkey', caKey, '-CAcreateserial', '-CAserial', join(caDir, 'ca.srl'), '-days', String(DAYS), '-sha256', '-extfile', ext, '-extensions', 'v3', '-out', crt);
openssl('x509', '-in', caCrt, '-outform', 'der', '-out', join(outDir, 'Thuis-CA.cer'));
openssl('verify', '-CAfile', caCrt, crt);
const until = openssl('x509', '-in', crt, '-noout', '-enddate').trim().replace('notAfter=', '');
rmSync(tmp, { recursive: true, force: true });

console.log(`✓ Server certificate for ${san.replaceAll('DNS:', '').replaceAll('IP:', '')}, valid until ${until}

Next:
  1. Copy ${crt} and ${key}
     to the "ssl" share of Home Assistant (smb://<IP of your Home Assistant machine>/ssl).
  2. Thuis app → Configuration: ssl on, certfile thuis.crt, keyfile thuis.key → Save, Restart.
  3. Only the first time, per iPad/iPhone: AirDrop ${join(outDir, 'Thuis-CA.cer')},
     Settings → Profile Downloaded → Install, then Settings → General → About →
     Certificate Trust Settings → switch on "Thuis lokaal".
  4. Open https://${host}:8099
Renew before it expires: run this again and repeat steps 1–2 (devices keep trusting the authority).`);

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function decodeKey(seed) {
  return crypto.createHash('sha256').update(Buffer.from(String(seed), 'utf8')).digest();
}

function b64urlDecode(value) {
  const text = String(value).trim();
  const pad = text.length % 4 === 0 ? '' : '='.repeat(4 - (text.length % 4));
  return Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function b64urlEncode(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

function signingKey(key) {
  return key.subarray(0, 16);
}

function encryptionKey(key) {
  return key.subarray(16);
}

function encrypt(plain, key) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-cbc', encryptionKey(key), iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(plain, 'utf8')), cipher.final()]);
  const ts = Buffer.alloc(8);
  ts.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000)));
  const head = Buffer.concat([Buffer.from([0x80]), ts, iv, ciphertext]);
  const hmac = crypto.createHmac('sha256', signingKey(key)).update(head).digest();
  return b64urlEncode(Buffer.concat([head, hmac]));
}

function decrypt(token, key) {
  const data = b64urlDecode(token);
  if (data.length < 1 + 8 + 16 + 32 || data[0] !== 0x80) {
    throw new Error('密钥格式无法识别');
  }
  const head = data.subarray(0, data.length - 32);
  const hmac = data.subarray(data.length - 32);
  const expected = crypto.createHmac('sha256', signingKey(key)).update(head).digest();
  if (!crypto.timingSafeEqual(expected, hmac)) throw new Error('密钥校验失败');
  const iv = data.subarray(9, 25);
  const ciphertext = data.subarray(25, data.length - 32);
  const decipher = crypto.createDecipheriv('aes-128-cbc', encryptionKey(key), iv);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function loadKey(instanceDir) {
  const file = path.join(instanceDir, 'encryption-seed.txt');
  let seed = '';
  if (fs.existsSync(file)) seed = fs.readFileSync(file, 'utf8').trim();
  if (!seed) {
    seed = crypto.randomBytes(16).toString('hex');
    fs.mkdirSync(instanceDir, { recursive: true });
    fs.writeFileSync(file, seed);
  }
  return decodeKey(seed);
}

module.exports = { encrypt, decrypt, loadKey, decodeKey };

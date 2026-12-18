import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdir, open, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export type BaseWebhookCredentials = { endpoint: string; secret: string; headers?: Record<string, string> };

function keyPath() {
  const file = process.env.ORGMAP_BASE_WEBHOOKS_KEY_FILE ?? process.env.ORGMAP_BASE_WEBHOOK_KEY_FILE;
  if (file) return resolve(file);
  const dataDir = process.env.ORGMAP_DATA_DIR;
  return dataDir
    ? resolve(join(dataDir, "base-webhooks.key"))
    : resolve(".orgmap/base-webhooks.key");
}

async function readKey(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.size !== 32 ||
      stat.uid !== process.getuid?.()) throw Error("BASE_WEBHOOK_KEY_UNAVAILABLE");
    return await file.readFile();
  } finally {
    await file.close();
  }
}

async function encryptionKey(create = false) {
  const path = keyPath();
  try {
    try {
      return await readKey(path);
    } catch (error) {
      if (!create || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temp = path + "." + randomBytes(12).toString("hex") + ".tmp";
    await writeFile(temp, randomBytes(32), { flag: "wx", mode: 0o600, flush: true });
    try {
      // Publishing the finished inode atomically leaves concurrent readers one key.
      await link(temp, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    } finally {
      await unlink(temp);
    }
    return await readKey(path);
  } catch {
    throw Error("BASE_WEBHOOK_KEY_UNAVAILABLE");
  }
}

const aad = (org: string, connection: string) => Buffer.from(JSON.stringify(["orgmap-base-webhook-v1", org, connection]));

export async function sealBaseWebhook(org: string, connection: string, credentials: BaseWebhookCredentials, allowCreateKey: boolean) {
  const key = await encryptionKey(allowCreateKey);
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad(org, connection));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(credentials), "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString("base64url")).join(".");
  } finally {
    key.fill(0);
  }
}

export async function openBaseWebhook(org: string, connection: string, envelope: string): Promise<BaseWebhookCredentials> {
  const key = await encryptionKey();
  try {
    const [iv, tag, ciphertext] = envelope.split(".").map(part => Buffer.from(part, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad(org, connection));
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"));
  } catch {
    throw Error("BASE_WEBHOOK_CREDENTIALS_UNAVAILABLE");
  } finally {
    key.fill(0);
  }
}

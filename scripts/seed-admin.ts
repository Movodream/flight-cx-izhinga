import { parseEnv } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';
import { connectMongo, disconnectMongo, ensureIndexes, upsertAdmin } from '@izhinga/database';
import { hashPassword } from '@izhinga/security';

loadRootEnvFile();
const env = parseEnv();
const email = process.env.ADMIN_EMAIL?.trim();
const password = process.env.ADMIN_PASSWORD;
// Shorter passwords are tolerated only for local development; deployed environments need 12+.
const minLength = env.APP_ENV === 'local' ? 8 : 12;

if (
  !email ||
  !password ||
  password.length < minLength ||
  email.startsWith('<') ||
  password.startsWith('<')
) {
  console.error(
    `Set ADMIN_EMAIL and ADMIN_PASSWORD (at least ${minLength} characters) in .env, then retry.`,
  );
  process.exit(1);
}

await connectMongo({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB });
await ensureIndexes();
const result = await upsertAdmin(email, await hashPassword(password));
console.log(`Admin account ${result}. Remove ADMIN_PASSWORD from .env now.`);
await disconnectMongo();

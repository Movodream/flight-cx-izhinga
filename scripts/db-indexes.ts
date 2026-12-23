import { parseEnv } from '@izhinga/config';
import { loadRootEnvFile } from '@izhinga/config/load-env';
import { connectMongo, disconnectMongo, ensureIndexes } from '@izhinga/database';

loadRootEnvFile();
const env = parseEnv();
await connectMongo({ uri: env.MONGODB_URI, dbName: env.MONGODB_DB });
console.log(`Indexes ensured for: ${(await ensureIndexes()).join(', ')}`);
await disconnectMongo();

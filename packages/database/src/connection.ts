import mongoose, { type ClientSession } from 'mongoose';

const KEY = Symbol.for('izhinga.mongo.connection');
type Holder = { [KEY]?: Promise<typeof mongoose> };
const holder = globalThis as unknown as Holder;

/** Connect once per process (cached on globalThis so Next.js hot reload does not leak connections). */
export function connectMongo(options: { uri: string; dbName: string }): Promise<typeof mongoose> {
  holder[KEY] ??= mongoose
    .connect(options.uri, {
      dbName: options.dbName,
      serverSelectionTimeoutMS: 3000,
      maxPoolSize: 20,
      socketTimeoutMS: 45_000,
      // Production indexes are created by `npm run db:indexes`, not by every instance at startup.
      autoIndex: process.env.NODE_ENV !== 'production',
      // Critical writes must be majority-durable.
      writeConcern: { w: 'majority' },
      readConcernLevel: 'majority',
    })
    .catch((err: unknown) => {
      holder[KEY] = undefined;
      throw err;
    });
  return holder[KEY];
}

export async function disconnectMongo(): Promise<void> {
  if (holder[KEY]) {
    await mongoose.disconnect();
    holder[KEY] = undefined;
  }
}

export async function pingMongo(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('not connected');
  await db.admin().ping();
}

/**
 * Run `fn` in a replica-set transaction (majority read/write concern).
 * Callers must not perform external IO (HTTP, queues, storage) inside `fn`.
 */
export function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(fn, {
    readConcern: { level: 'majority' },
    writeConcern: { w: 'majority' },
  });
}

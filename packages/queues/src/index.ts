import { Redis } from 'ioredis';

/**
 * `blocking: true` is for BullMQ workers (they require maxRetriesPerRequest: null).
 * Web request paths use the default, which fails fast instead of hanging when Redis is down.
 */
export function createRedisConnection(url: string, options: { blocking?: boolean } = {}): Redis {
  return new Redis(url, {
    lazyConnect: true,
    connectTimeout: 3000,
    ...(options.blocking
      ? { maxRetriesPerRequest: null }
      : { maxRetriesPerRequest: 1, commandTimeout: 2000 }),
  });
}

/** `lazyConnect` clients start in the 'wait' state, so connect once before first use. */
export async function connectRedis(connection: Redis): Promise<void> {
  if (connection.status === 'wait') await connection.connect();
}

export async function pingRedis(connection: Redis): Promise<void> {
  await connectRedis(connection);
  const reply = await connection.ping();
  if (reply !== 'PONG') throw new Error('unexpected ping reply');
}

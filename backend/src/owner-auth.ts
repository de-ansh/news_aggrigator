import type { FastifyInstance } from 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    userEmail: string;
    isAdmin: boolean;
  }
}

/** Only the configured owner can read/write private data. Local dev retains its no-login mode. */
export function installOwnerAuth(app: FastifyInstance, configuredEmail?: string) {
  const owner = configuredEmail?.trim().toLowerCase();
  app.decorateRequest('userEmail', '');
  app.decorateRequest('isAdmin', false);
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'GET' && request.url === '/healthz') return;
    const header = request.headers['x-forwarded-email'];
    const email = typeof header === 'string' ? header.trim().toLowerCase() : '';
    if (owner && !email) return reply.code(401).send({ error: 'Not signed in' });
    if (owner && email !== owner) return reply.code(403).send({ error: 'This is a private reading workspace' });
    request.userEmail = owner || email || 'local';
    request.isAdmin = true;
    reply.header('Cache-Control', 'no-store');
  });
}

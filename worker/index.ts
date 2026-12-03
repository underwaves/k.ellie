import { createApp } from './app';
import type { Env } from './env';
import { makeVerifier } from './lib/slip/verifier';
import { housekeeping } from './services/orders';

const app = createApp();

export default {
  fetch(req, env, ctx) {
    return app.fetch(req, env, ctx);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(housekeeping({ env, now: Date.now, verifier: makeVerifier(env) }));
  },
} satisfies ExportedHandler<Env>;

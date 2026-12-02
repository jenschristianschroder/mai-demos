import { createApp } from './app.ts';
import { configSchema } from './config.ts';

const parsed = configSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid server configuration:', parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
  process.exit(1);
}
const config = parsed.data;
const server = createApp(config).listen(config.PORT, config.HOST, () => {
  console.log(`MAI demo server listening on http://${config.HOST}:${config.PORT}`);
});
server.requestTimeout = 240_000;

const shutdown = () => {
  server.close((error) => {
    if (error) { console.error('Server shutdown failed:', error.message); process.exitCode = 1; }
  });
  setTimeout(() => server.closeAllConnections(), 5000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

process.env.UV_THREADPOOL_SIZE ||= '12';
const { loadConfig } = await import('./config.js');
const { createApp } = await import('./server.js');
let cfg;
try { cfg = loadConfig(); } catch (e) { console.error(e.message); process.exit(1); }
const app = createApp(cfg);
app.server.listen(cfg.port, cfg.bind, () => { console.log(`${cfg.role} ${cfg.bind}:${cfg.port}`); app.startSync(); });
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { app.sync(true).finally(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });

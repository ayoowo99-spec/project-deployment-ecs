const http = require("http");
const os = require("os");

const PORT = process.env.PORT || 8080;
const APP_NAME = process.env.APP_NAME || "ECS Deployment Demo";
const OWNER = process.env.OWNER || "Ayomide Owolabi";
const startedAt = new Date();

function page() {
  const uptime = Math.floor((Date.now() - startedAt.getTime()) / 1000);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${APP_NAME}</title>
<style>
  :root {
    --ink: #0b1220;
    --paper: #f2f4f8;
    --line: #c9d2e0;
    --live: #0f7b5f;
    --accent: #1d4ed8;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    background: var(--paper);
    color: var(--ink);
    font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  main {
    width: 100%;
    max-width: 620px;
    background: #fff;
    border: 1px solid var(--line);
  }
  header {
    padding: 22px 24px;
    border-bottom: 1px solid var(--line);
  }
  .status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--live);
  }
  .dot {
    width: 7px; height: 7px;
    border-radius: 50%;
    background: var(--live);
  }
  h1 {
    margin: 12px 0 4px;
    font-size: 22px;
    line-height: 1.25;
    letter-spacing: -0.01em;
  }
  .sub { margin: 0; font-size: 13px; color: #5a6579; }
  dl { margin: 0; }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 13px 24px;
    border-bottom: 1px solid #e6eaf1;
    font-size: 13px;
  }
  .row:last-of-type { border-bottom: 0; }
  dt { color: #5a6579; }
  dd { margin: 0; text-align: right; word-break: break-all; }
  .task { color: var(--accent); font-weight: 600; }
  footer {
    padding: 14px 24px;
    border-top: 1px solid var(--line);
    font-size: 11px;
    color: #5a6579;
  }
</style>
</head>
<body>
  <main>
    <header>
      <span class="status"><span class="dot"></span>Serving traffic</span>
      <h1>${APP_NAME}</h1>
      <p class="sub">Docker container running on Amazon ECS, reached through an Application Load Balancer.</p>
    </header>
    <dl>
      <div class="row"><dt>Container hostname</dt><dd class="task">${os.hostname()}</dd></div>
      <div class="row"><dt>Container port</dt><dd>${PORT}</dd></div>
      <div class="row"><dt>Platform</dt><dd>${os.type()} ${os.arch()}</dd></div>
      <div class="row"><dt>Node version</dt><dd>${process.version}</dd></div>
      <div class="row"><dt>Uptime</dt><dd>${uptime}s</dd></div>
      <div class="row"><dt>Started</dt><dd>${startedAt.toISOString()}</dd></div>
    </dl>
    <footer>Built by ${OWNER} &middot; Refresh to see the hostname change when more than one task is registered.</footer>
  </main>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", host: os.hostname() }));
    return;
  }

  if (req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(page());
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found\n");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Listening on 0.0.0.0:${PORT}`);
});

// Let ECS stop the task cleanly instead of waiting for the kill timeout.
process.on("SIGTERM", () => server.close(() => process.exit(0)));

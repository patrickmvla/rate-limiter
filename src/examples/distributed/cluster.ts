import { serve } from "bun";
import {
  createRateLimiter,
  createRateLimiterMiddleware,
  LogLevel,
} from "../.."; // ✅ Import LogLevel
import { RedisStorage } from "../../storage/redis-storage";
import Redis from "ioredis";

// Configuration
const PORT = parseInt(process.env.PORT || "3000");
const INSTANCE_ID = process.env.INSTANCE_ID || `instance-${PORT}`;
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

// Create Redis client
const redis = new Redis(REDIS_URL);

// Create distributed rate limiter
const rateLimiter = createRateLimiter({
  strategy: "sliding-window",
  windowMs: 60 * 1000,
  maxRequests: 1000, // 1000 requests per minute across all instances
  storage: new RedisStorage(redis, "distributed:"),
  enableMetrics: true,
  logger: {
    level: LogLevel.INFO, // ✅ Corrected: Use LogLevel enum
    prefix: `[${INSTANCE_ID}]`,
  },
});

// ✅ Corrected: Define the core API logic as a standalone handler
async function apiRouter(request: Request): Promise<Response> {
  const url = new URL(request.url);

  // Simulate work
  await Bun.sleep(Math.random() * 100);

  return new Response(
    JSON.stringify({
      message: "Request processed",
      instance: INSTANCE_ID,
      timestamp: new Date().toISOString(),
      path: url.pathname,
    }),
    {
      headers: { "Content-Type": "application/json" },
    }
  );
}

// ✅ Corrected: Create the middleware wrapper
const rateLimitedApiHandler = createRateLimiterMiddleware({
  rateLimiter,
  // keyGenerator now receives the standard Request object
  keyGenerator: (req) => {
    const clientId = req.headers.get("x-client-id") || "anonymous";
    return `client:${clientId}`;
  },
})(apiRouter); // ✅ Corrected: Apply the wrapper to the apiRouter

// Instance coordination logic (unchanged, it is correct)
const instanceRegistry = {
  async register() {
    await redis.sadd("instances", INSTANCE_ID);
    await redis.setex(
      `instance:${INSTANCE_ID}:heartbeat`,
      30,
      Date.now().toString()
    );
    console.log(`✅ Instance ${INSTANCE_ID} registered`);
  },
  async heartbeat() {
    await redis.setex(
      `instance:${INSTANCE_ID}:heartbeat`,
      30,
      Date.now().toString()
    );
  },
  async getActiveInstances() {
    const instances = await redis.smembers("instances");
    const active = [];
    for (const instance of instances) {
      const heartbeat = await redis.get(`instance:${instance}:heartbeat`);
      if (heartbeat) {
        active.push({ id: instance, lastSeen: new Date(parseInt(heartbeat)) });
      } else {
        await redis.srem("instances", instance);
      }
    }
    return active;
  },
  async unregister() {
    await redis.srem("instances", INSTANCE_ID);
    await redis.del(`instance:${INSTANCE_ID}:heartbeat`);
    console.log(`👋 Instance ${INSTANCE_ID} unregistered`);
  },
};

// Application setup (unchanged, it is correct)
await instanceRegistry.register();
const heartbeatInterval = setInterval(() => {
  instanceRegistry.heartbeat().catch(console.error);
}, 10000);
process.on("SIGINT", async () => {
  clearInterval(heartbeatInterval);
  await instanceRegistry.unregister();
  await redis.quit();
  process.exit(0);
});

// Main server
serve({
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);

    // Non-rate-limited admin/health routes
    if (url.pathname === "/health") {
      return new Response(
        JSON.stringify({
          status: "healthy",
          instance: INSTANCE_ID,
          timestamp: new Date().toISOString(),
        }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }
    if (url.pathname === "/cluster/status") {
      const instances = await instanceRegistry.getActiveInstances();
      const metrics = rateLimiter.getMetrics();
      return new Response(
        JSON.stringify(
          {
            cluster: {
              instances: instances.length,
              activeInstances: instances,
            },
            metrics,
            currentInstance: INSTANCE_ID,
          },
          null,
          2
        ),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // ✅ Corrected: Route API requests to the single protected handler
    if (url.pathname.startsWith("/api/")) {
      return rateLimitedApiHandler(request);
    }

    // Load test page
    if (url.pathname === "/load-test") {
      return new Response(getLoadTestHtml(), {
        headers: { "Content-Type": "text/html" },
      });
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`🚀 Instance ${INSTANCE_ID} running on port ${PORT}`);
console.log(`📊 Cluster status: http://localhost:${PORT}/cluster/status`);
console.log(`🔨 Load test: http://localhost:${PORT}/load-test`);

function getLoadTestHtml() {
  // HTML content is correct and remains unchanged
  return `
<!DOCTYPE html>
<html>
<head>
    <title>Distributed Rate Limiter - Load Test</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 40px; }
        .controls { margin: 20px 0; }
        button { margin: 5px; padding: 10px 20px; font-size: 16px; }
        .stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
        .stat-card { padding: 15px; background: #f0f0f0; border-radius: 5px; }
    </style>
</head>
<body>
    <h1>Distributed Load Tester</h1>
    <div class="controls">
        <input type="text" id="clientId" value="client-123" placeholder="Client ID">
        <input type="number" id="requestsPerSecond" value="50" placeholder="Requests/sec">
        <input type="number" id="duration" value="10" placeholder="Duration (sec)">
        <button id="startBtn" onclick="startLoadTest()">Start Test</button>
        <button id="stopBtn" onclick="stopLoadTest()" disabled>Stop Test</button>
    </div>
    <div class="stats" id="stats"></div>
    <script>
        let testInterval;
        let stats = { sent: 0, success: 0, failed: 0 };
        function startLoadTest() {
            document.getElementById('startBtn').disabled = true;
            document.getElementById('stopBtn').disabled = false;
            stats = { sent: 0, success: 0, failed: 0, instances: new Set() };
            const rps = document.getElementById('requestsPerSecond').value;
            const duration = document.getElementById('duration').value * 1000;
            const clientId = document.getElementById('clientId').value;
            const delay = 1000 / rps;
            
            testInterval = setInterval(async () => {
                stats.sent++;
                try {
                    const res = await fetch('/api/data', { headers: { 'X-Client-ID': clientId } });
                    if (res.ok) {
                        stats.success++;
                        const data = await res.json();
                        stats.instances.add(data.instance);
                    } else {
                        stats.failed++;
                    }
                } catch (e) {
                    stats.failed++;
                }
                updateStats();
            }, delay);
            setTimeout(stopLoadTest, duration);
        }
        function stopLoadTest() {
            clearInterval(testInterval);
            document.getElementById('startBtn').disabled = false;
            document.getElementById('stopBtn').disabled = true;
        }
        function updateStats() {
            const statsEl = document.getElementById('stats');
            statsEl.innerHTML = \`
                <div class="stat-card"><strong>Sent:</strong> \${stats.sent}</div>
                <div class="stat-card"><strong>Success:</strong> \${stats.success}</div>
                <div class="stat-card"><strong>Rate Limited:</strong> \${stats.failed}</div>
                <div class="stat-card"><strong>Instances Hit:</strong> \${stats.instances.size}</div>
            \`;
        }
    </script>
</body>
</html>
  `;
}

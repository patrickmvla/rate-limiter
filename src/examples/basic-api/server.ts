import { serve } from "bun";
import {
  createRateLimiter,
  createRateLimiterMiddleware,
  LogLevel,
} from "../..";
import { MemoryStorage } from "../../storage/memory-storage";

// Create rate limiter with token bucket strategy
const rateLimiter = createRateLimiter({
  strategy: "token-bucket",
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 100, // 100 requests per minute
  storage: new MemoryStorage(),
  enableMetrics: true,
  logger: {
    level: LogLevel.INFO, // Corrected: Use LogLevel enum
    prefix: "[API]",
  },
});

// Create a dedicated router function for API routes
// This function will be our "main handler" that the middleware wraps.
async function apiRouter(request: Request): Promise<Response> {
  const url = new URL(request.url);

  switch (url.pathname) {
    case "/api/users": {
      await Bun.sleep(100);
      return new Response(
        JSON.stringify({
          users: [
            { id: 1, name: "Alice" },
            { id: 2, name: "Bob" },
            { id: 3, name: "Charlie" },
          ],
        }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }
    case "/api/posts": {
      await Bun.sleep(50);
      return new Response(
        JSON.stringify({
          posts: [
            { id: 1, title: "Hello World", author: "Alice" },
            { id: 2, title: "Rate Limiting in Bun", author: "Bob" },
          ],
        }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }
    case "/api/metrics": {
      const metrics = rateLimiter.getMetrics();
      return new Response(JSON.stringify(metrics, null, 2), {
        headers: { "Content-Type": "application/json" },
      });
    }
    case "/api/reset": {
      const key = url.searchParams.get("key");
      if (key) {
        await rateLimiter.reset(key);
        return new Response(
          JSON.stringify({ message: `Reset rate limit for key: ${key}` }),
          {
            headers: { "Content-Type": "application/json" },
          }
        );
      }
      return new Response("Missing key parameter", { status: 400 });
    }
    default:
      return new Response("API Route Not Found", { status: 404 });
  }
}

// Create the middleware wrapper
const rateLimitedApiHandler = createRateLimiterMiddleware({
  rateLimiter,
  // keyGenerator receives the standard Request object
  keyGenerator: (req) => {
    const apiKey = req.headers.get("x-api-key");
    if (apiKey) {
      return `api:${apiKey}`;
    }
    const ip =
      req.headers.get("x-forwarded-for") ||
      req.headers.get("x-real-ip") ||
      "anonymous";
    return `ip:${ip}`;
  },
  // onLimitReached receives the request and the result from the limiter
  onLimitReached: (req, result) => {
    return new Response(
      JSON.stringify({
        error: "Too Many Requests",
        message: "Rate limit exceeded. Please try again later.",
        retryAfter: result.retryAfter, // Use the result object directly
      }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
        },
      }
    );
  },
})(apiRouter); // Wrap the apiRouter with the middleware

// Main server
serve({
  port: 3000,
  async fetch(request) {
    const url = new URL(request.url);

    // Health check endpoint (no rate limiting)
    if (url.pathname === "/health") {
      return new Response("OK");
    }

    // Route API requests to the protected handler
    if (url.pathname.startsWith("/api/")) {
      return rateLimitedApiHandler(request);
    }

    // Serve the main HTML page
    if (url.pathname === "/") {
      return new Response(getIndexHtml(), {
        headers: { "Content-Type": "text/html" },
      });
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log("🚀 Server running on http://localhost:3000");
console.log("📊 Metrics available at http://localhost:3000/api/metrics");

function getIndexHtml() {
  return `
<!DOCTYPE html>
<html>
<head>
    <title>Rate Limiter Demo</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 40px; }
        button { margin: 10px; padding: 10px 20px; font-size: 16px; cursor: pointer; }
        #output { margin-top: 20px; padding: 20px; background: #f0f0f0; border-radius: 5px; }
        .error { color: red; }
        .success { color: green; }
        .rate-limit-info { margin-top: 10px; font-size: 14px; color: #666; }
    </style>
</head>
<body>
    <h1>Rate Limiter Demo</h1>
    <p>Click the buttons to make API requests. You have 100 requests per minute.</p>
    
    <div>
        <button onclick="makeRequest('/api/users')">Get Users</button>
        <button onclick="makeRequest('/api/posts')">Get Posts</button>
        <button onclick="makeRequest('/api/metrics')">View Metrics</button>
        <button onclick="makeMultipleRequests(10)">Make 10 Requests</button>
        <button onclick="makeMultipleRequests(50)">Make 50 Requests</button>
    </div>
    
    <div>
        <h3>API Key Test</h3>
        <input type="text" id="apiKey" placeholder="Enter API key" />
        <button onclick="makeRequestWithApiKey()">Test with API Key</button>
    </div>
    
    <div id="output"></div>
    
    <script>
        let requestCount = 0;
        
        async function makeRequest(endpoint) {
            requestCount++;
            const output = document.getElementById('output');
            
            try {
                const response = await fetch(endpoint);
                const headers = {};
                response.headers.forEach((value, key) => {
                    if (key.toLowerCase().includes('ratelimit') || key.toLowerCase() === 'retry-after') {
                        headers[key] = value;
                    }
                });
                
                const data = await response.json();
                
                if (response.ok) {
                    output.innerHTML = \`
                        <div class="success">
                            <strong>Request #\${requestCount} Success!</strong>
                            <pre>\${JSON.stringify(data, null, 2)}</pre>
                            <div class="rate-limit-info">
                                Rate Limit Info: \${JSON.stringify(headers, null, 2)}
                            </div>
                        </div>
                    \`;
                } else {
                    output.innerHTML = \`
                        <div class="error">
                            <strong>Request #\${requestCount} Failed!</strong>
                            <pre>\${JSON.stringify(data, null, 2)}</pre>
                            <div class="rate-limit-info">
                                Rate Limit Info: \${JSON.stringify(headers, null, 2)}
                            </div>
                        </div>
                    \`;
                }
            } catch (error) {
                output.innerHTML = \`<div class="error">Error: \${error.message}</div>\`;
            }
        }
        
        async function makeRequestWithApiKey() {
            const apiKey = document.getElementById('apiKey').value;
            const output = document.getElementById('output');
            
            try {
                const response = await fetch('/api/users', {
                    headers: {
                        'X-API-Key': apiKey
                    }
                });
                
                const data = await response.json();
                output.innerHTML = \`
                    <div class="\${response.ok ? 'success' : 'error'}">
                        <strong>API Key Request (\${apiKey})</strong>
                        <pre>\${JSON.stringify(data, null, 2)}</pre>
                    </div>
                \`;
            } catch (error) {
                output.innerHTML = \`<div class="error">Error: \${error.message}</div>\`;
            }
        }
        
        async function makeMultipleRequests(count) {
            const output = document.getElementById('output');
            output.innerHTML = \`<div>Making \${count} requests...</div>\`;
            
            let successful = 0;
            let failed = 0;
            
            for (let i = 0; i < count; i++) {
                try {
                    const response = await fetch('/api/users');
                    if (response.ok) {
                        successful++;
                    } else {
                        failed++;
                    }
                } catch (error) {
                    failed++;
                }
            }
            
            output.innerHTML = \`
                <div>
                    <strong>Batch Request Results:</strong><br>
                    Successful: <span class="success">\${successful}</span><br>
                    Rate Limited: <span class="error">\${failed}</span>
                </div>
            \`;
        }
    </script>
</body>
</html>
  `;
}

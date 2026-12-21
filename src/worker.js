const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({
        ok: true,
        app: env.APP_NAME || "ELPRO AI STUDIO",
        databaseConfigured: Boolean(env.DB),
        geminiSecretConfigured: Boolean(env.GEMINI_API_KEY),
        videoGeneration: "not_configured"
      });
    }

    if (url.pathname.startsWith("/api/")) {
      return json({
        error: "API route not implemented yet",
        message: "Authentication, generation queue and provider adapters must be configured before enabling paid AI requests."
      }, 501);
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("ELPRO AI STUDIO assets are not configured.", { status: 503 });
  }
};

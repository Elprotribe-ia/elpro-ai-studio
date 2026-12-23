import { handleAssistantRequest } from "./assistant.js";

const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders }
  });

const cookie = (value, maxAge) =>
  `elpro_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const clearCookie = "elpro_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";

const PASSWORD_ITERATIONS = 100000;
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2,"0")).join("");
const randomHex = n => {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return hex(bytes);
};
async function digest(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function passwordHash(password, saltHex) {
  const salt = Uint8Array.from(saltHex.match(/.{2}/g), x => parseInt(x,16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:PASSWORD_ITERATIONS,hash:"SHA-256"},key,256);
  return hex(bits);
}
function getCookie(request, name) {
  const item = (request.headers.get("Cookie") || "").split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="));
  return item ? item.slice(name.length+1) : "";
}
function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}
async function currentUser(request, env) {
  const token = getCookie(request,"elpro_session");
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT u.id,u.email,u.display_name,u.role,u.status FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ? AND u.status='active'"
  ).bind(await digest(token),new Date().toISOString()).first();
  return row || null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") && !env.DB) return json({error:"D1 database binding DB is missing"},503);

    if (url.pathname === "/api/health") {
      return json({ok:true,app:env.APP_NAME||"ELPRO AI STUDIO",databaseConfigured:Boolean(env.DB),geminiSecretConfigured:Boolean(env.GEMINI_API_KEY),maishaPaySandbox:{publicKeyConfigured:Boolean(env.MAISHAPAY_SANDBOX_PUBLIC_KEY),secretKeyConfigured:Boolean(env.MAISHAPAY_SANDBOX_SECRET_KEY),publicKeyFormatValid:Boolean(env.MAISHAPAY_SANDBOX_PUBLIC_KEY&&env.MAISHAPAY_SANDBOX_PUBLIC_KEY.startsWith("MP-SBPK-")),secretKeyFormatValid:Boolean(env.MAISHAPAY_SANDBOX_SECRET_KEY&&env.MAISHAPAY_SANDBOX_SECRET_KEY.startsWith("MP-SBSK-"))},paymentMode:"sandbox_only",videoGeneration:"not_configured"});
    }

    if (url.pathname.startsWith("/api/auth/") && request.method !== "POST" && url.pathname !== "/api/auth/me") {
      return json({error:"Method not allowed"},405);
    }

    if (url.pathname === "/api/auth/register" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      let stage = "request";
      try {
        let body;
        try { body = await request.json(); } catch { return json({error:"Requête invalide"},400); }
        const name = String(body.name||"").trim().slice(0,80);
        const email = String(body.email||"").trim().toLowerCase();
        const password = String(body.password||"");
        if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
          return json({error:"Vérifie ton nom et ton adresse e-mail."},400);
        if (password.length < 8 || password.length > 128)
          return json({error:"Le mot de passe doit contenir entre 8 et 128 caractères."},400);

        stage = "database_lookup";
        const existing = await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
        if (existing) return json({error:"Cette adresse e-mail possède déjà un compte. Essaie de te connecter."},409);

        stage = "password_hash_id";
        const id = crypto.randomUUID();
        stage = "password_hash_salt";
        const salt = randomHex(16);
        stage = "password_hash_derive";
        const hash = await passwordHash(password,salt);
        stage = "password_hash_session_token";
        const token = randomHex(32);
        stage = "password_hash_session_digest";
        const tokenHash = await digest(token);
        const expires = new Date(Date.now()+7*24*60*60*1000).toISOString();

        stage = "database_insert";
        await env.DB.batch([
          env.DB.prepare("INSERT INTO users (id,email,display_name,password_hash,password_salt) VALUES (?,?,?,?,?)").bind(id,email,name,hash,salt),
          env.DB.prepare("INSERT INTO subscriptions (id,user_id,plan_id,status,starts_at,renewal_mode) VALUES (?,?,?,'active',?,'manual')").bind(crypto.randomUUID(),id,"free",new Date().toISOString()),
          env.DB.prepare("INSERT INTO credit_ledger (id,user_id,amount,reason) VALUES (?,?,?,'Bienvenue - offre Free')").bind(crypto.randomUUID(),id,10),
          env.DB.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),id,tokenHash,expires)
        ]);
        return json({ok:true,user:{id,email,name,role:"user"}},201,{"Set-Cookie":cookie(token,604800)});
      } catch (e) {
        console.error("ELPRO_REGISTER_FAILURE", {stage, name:e?.name || "Error", message:String(e?.message || e).slice(0,300)});
        return json({error:"Inscription temporairement indisponible. Code: REGISTER_"+stage.toUpperCase()},503);
      }
    }

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      let body;
      try { body = await request.json(); } catch { return json({error:"Requête invalide"},400); }
      const email = String(body.email||"").trim().toLowerCase();
      const password = String(body.password||"");
      const user = await env.DB.prepare("SELECT id,email,display_name,password_hash,password_salt,role,status FROM users WHERE email=?").bind(email).first();
      if (!user || user.status !== "active" || (await passwordHash(password,user.password_salt)) !== user.password_hash)
        return json({error:"E-mail ou mot de passe incorrect."},401);
      const token = randomHex(32);
      const expires = new Date(Date.now()+7*24*60*60*1000).toISOString();
      await env.DB.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)").bind(crypto.randomUUID(),user.id,await digest(token),expires).run();
      return json({ok:true,user:{id:user.id,email:user.email,name:user.display_name,role:user.role}},200,{"Set-Cookie":cookie(token,604800)});
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      const token = getCookie(request,"elpro_session");
      if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(token)).run();
      return json({ok:true},200,{"Set-Cookie":clearCookie});
    }

    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const user = await currentUser(request,env);
      return user ? json({ok:true,user:{id:user.id,email:user.email,name:user.display_name,role:user.role}}) : json({ok:false,user:null},401);
    }

    if (url.pathname.startsWith("/api/assistant/")) {
      if (!env.DB) return json({error:"D1 database binding DB is missing"},503);
      if (request.method !== "GET" && !sameOrigin(request)) return json({error:"Origin refusée"},403);
      const user = await currentUser(request,env);
      if (!user) return json({error:"Connexion requise."},401);
      return handleAssistantRequest(request,env,user,url.pathname);
    }

    // Video job intake: persist an authenticated request only. No queue dispatch or credit debit yet.
    if (url.pathname === "/api/video/jobs" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      const user = await currentUser(request,env);
      if (!user) return json({error:"Connexion requise."},401);
      let body;
      try { body = await request.json(); } catch { return json({error:"Requête invalide."},400); }
      const requestId = String(body.requestId || "").trim();
      const pipeline = String(body.pipeline || "").trim();
      const prompt = String(body.prompt || "").trim();
      const aspectRatio = String(body.aspectRatio || "").trim();
      const inputAssetRef = body.inputAssetRef == null ? null : String(body.inputAssetRef).trim().slice(0,500);
      const allowedPipelines = ["text-to-video","image-to-video","ai-ad"];
      const allowedRatios = ["16:9","9:16","1:1"];
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(requestId)) return json({error:"requestId invalide (8 à 100 caractères)."},400);
      if (!allowedPipelines.includes(pipeline)) return json({error:"Pipeline non pris en charge."},400);
      if (prompt.length < 3 || prompt.length > 4000) return json({error:"Le prompt doit contenir entre 3 et 4000 caractères."},400);
      if (!allowedRatios.includes(aspectRatio)) return json({error:"Format vidéo non pris en charge."},400);
      if (pipeline === "image-to-video" && !inputAssetRef) return json({error:"Une référence d'image est requise pour ce mode."},400);
      try {
        const existing = await env.DB.prepare(
          "SELECT id,status,created_at FROM video_jobs WHERE user_id=? AND request_id=?"
        ).bind(user.id,requestId).first();
        if (existing) return json({ok:true,duplicate:true,job:existing,message:"Cette demande existe déjà. Aucune nouvelle tâche n'a été créée."});
        const id = crypto.randomUUID();
        await env.DB.prepare(
          "INSERT INTO video_jobs (id,user_id,request_id,pipeline,prompt,aspect_ratio,input_asset_ref,status) VALUES (?,?,?,?,?,?,?,'pending')"
        ).bind(id,user.id,requestId,pipeline,prompt,aspectRatio,inputAssetRef).run();
        return json({ok:true,stored:true,job:{id,requestId,pipeline,aspectRatio,status:"pending"},generation:"disabled",creditsDebited:0,message:"Demande enregistrée. Aucune vidéo n'est lancée tant que la file, le runner et le stockage ne sont pas configurés."},201);
      } catch (error) {
        console.error("ELPRO_VIDEO_JOB_STORE_FAILURE",{name:error?.name||"Error",message:String(error?.message||error).slice(0,240)});
        return json({error:"Impossible d'enregistrer la demande vidéo."},503);
      }
    }

    if (url.pathname === "/api/video/jobs" && request.method === "GET") {
      const user = await currentUser(request,env);
      if (!user) return json({error:"Connexion requise."},401);
      const rows = await env.DB.prepare(
        "SELECT id,request_id,pipeline,aspect_ratio,status,output_key,error_code,created_at,updated_at FROM video_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT 50"
      ).bind(user.id).all();
      return json({ok:true,jobs:rows.results||[],generation:"disabled"});
    }

    if (url.pathname === "/api/video/jobs") return json({error:"Method not allowed"},405);

    // MaishaPay C2B: initiate a request only. A 202 response is NOT proof of payment.
    if (url.pathname === "/api/payments/create" && request.method === "POST") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      const user = await currentUser(request,env);
      if (!user) return json({error:"Connexion requise."},401);
      let body;
      try { body = await request.json(); } catch { return json({error:"Requête invalide."},400); }
      const catalog = {
        pro: { amount: 5000, label: "ELPRO AI STUDIO Pro" },
        premium: { amount: 12000, label: "ELPRO AI STUDIO Premium" },
        video: { amount: 500, label: "Génération vidéo à l'unité" }
      };
      const item = catalog[String(body.product || "")];
      const walletID = String(body.walletID || "").replace(/[\s-]/g,"");
      const providers = ["MPESA","ORANGE","AIRTEL","AFRICEL","MTN"];
      const provider = String(body.provider || "").toUpperCase();
      if (!item) return json({error:"Offre inconnue."},400);
      if (!/^\+?[0-9]{9,15}$/.test(walletID) || !providers.includes(provider))
        return json({error:"Numéro ou opérateur Mobile Money invalide."},400);

      // This deployment is deliberately locked to Sandbox. Live payments are not enabled.
      const publicKey = env.MAISHAPAY_SANDBOX_PUBLIC_KEY;
      const secretKey = env.MAISHAPAY_SANDBOX_SECRET_KEY;
      if (!publicKey || !secretKey) return json({error:"Clés Sandbox MaishaPay manquantes dans les secrets Cloudflare."},503);
      if (!publicKey.startsWith("MP-SBPK-") || !secretKey.startsWith("MP-SBSK-"))
        return json({error:"Format des clés Sandbox incorrect : MaishaPay attend une clé publique MP-SBPK- et une clé secrète MP-SBSK-. Aucune demande n'a été envoyée."},503);

      const reference = "ELPRO-" + randomHex(12).toUpperCase();
      const paymentId = crypto.randomUUID();
      await env.DB.prepare(
        "INSERT INTO payments (id,user_id,provider,provider_reference,amount_xaf,status) VALUES (?,?,?,?,?,'pending')"
      ).bind(paymentId,user.id,"maishapay",reference,item.amount).run();

      let response;
      try {
        response = await fetch("https://marchand.maishapay.online/api/payment/rest/vers1.0/merchant", {
          method:"POST",
          headers:{"content-type":"application/json","accept":"application/json"},
          body:JSON.stringify({
            gatewayMode: 0,
            publicApiKey: publicKey,
            secretApiKey: secretKey,
            transactionReference: reference,
            amount: item.amount,
            currency:"FCFA",
            customerFullName:user.display_name,
            customerPhoneNumber:walletID,
            customerEmailAddress:user.email,
            chanel:"MOBILEMONEY",
            provider,
            walletID
          })
        });
      } catch {
        return json({ok:false,reference,status:"pending",message:"Impossible de joindre MaishaPay. Le paiement n'est pas confirmé."},502);
      }
      let rawResponse = "";
      try { rawResponse = await response.text(); } catch {}
      let result = {};
      try { result = rawResponse ? JSON.parse(rawResponse) : {}; } catch {}
      const data = result?.original?.data || result?.data || result;
      const accepted = response.ok && String(data?.statusCode || "") === "202";
      if (!accepted) {
        await env.DB.prepare("UPDATE payments SET status='failed' WHERE id=? AND status='pending'").bind(paymentId).run();
        const providerMessage = String(data?.statusDescription || data?.message || result?.message || result?.exception?.message || "Réponse vide ou non JSON du serveur MaishaPay.").slice(0,240);
        const rayId = response.headers.get("cf-ray") || null;
        console.error("ELPRO_MAISHA_PAYMENT_REJECTED", {httpStatus:response.status, providerStatus:data?.statusCode || null, message:providerMessage, contentType:response.headers.get("content-type"), cfRay:rayId, responsePreview:rawResponse.slice(0,500), responseKeys:Object.keys(result || {})});
        const detail = response.status === 520
          ? "Le serveur MaishaPay a renvoyé une erreur 520 (réponse invalide ou vide côté serveur/proxy). Réessaie plus tard; si cela persiste, transmets le Ray ID au support MaishaPay."
          : providerMessage;
        return json({ok:false,reference,status:"failed",message:"MaishaPay HTTP "+response.status+" — "+detail,providerStatus:data?.statusCode || null,cfRay:rayId},502);
      }
      // Deliberately do not activate subscriptions or grant credits here.
      return json({ok:true,reference,status:"pending",message:"Demande envoyée. Confirme-la sur ton téléphone. Les crédits seront attribués après vérification du paiement."},202);
    }

    if (url.pathname === "/api/payments/history" && request.method === "GET") {
      const user = await currentUser(request,env);
      if (!user) return json({error:"Connexion requise."},401);
      const rows = await env.DB.prepare(
        "SELECT provider_reference,amount_xaf,status,created_at,confirmed_at FROM payments WHERE user_id=? ORDER BY created_at DESC LIMIT 30"
      ).bind(user.id).all();
      return json({ok:true,payments:rows.results || []});
    }

    // OpenMontage connectivity check: verifies the Render API and service token.
    // A 503 from the protected probe is expected until durable jobs are configured.
    if (url.pathname === "/api/openmontage/connection" && request.method === "GET") {
      if (!sameOrigin(request)) return json({error:"Origin refusée"},403);
      const user = await currentUser(request,env);
      if (!user) return json({error:"Connexion requise."},401);
      const baseUrl = String(env.OPENMONTAGE_API_URL || "").trim().replace(/\/+$/, "");
      const serviceToken = env.ELPRO_SERVICE_TOKEN;
      if (!baseUrl || !serviceToken) {
        return json({ok:false,apiConfigured:Boolean(baseUrl),tokenConfigured:Boolean(serviceToken),message:"Configuration OpenMontage incomplète dans Cloudflare."},503);
      }
      if (!baseUrl.startsWith("https://")) {
        return json({ok:false,message:"OPENMONTAGE_API_URL doit utiliser HTTPS."},503);
      }
      try {
        const healthResponse = await fetch(baseUrl + "/health", {
          headers: {"accept":"application/json"},
          signal: AbortSignal.timeout(12000)
        });
        let health = {};
        try { health = await healthResponse.json(); } catch {}
        if (!healthResponse.ok || health?.service !== "elpro-openmontage-integration") {
          return json({ok:false,apiReachable:false,authentication:"not_checked",message:"L'API Render répond, mais son identité ou son état de santé est inattendu."},502);
        }

        const authResponse = await fetch(baseUrl + "/v1/jobs/connection-check", {
          headers: {"accept":"application/json","authorization":"Bearer " + serviceToken},
          signal: AbortSignal.timeout(12000)
        });
        let authBody = {};
        try { authBody = await authResponse.json(); } catch {}
        const detail = String(authBody?.detail || "");
        const tokenAccepted = authResponse.status === 503 &&
          detail.includes("durable job store is not configured");
        if (authResponse.status === 401) {
          return json({ok:false,apiReachable:true,authentication:"rejected",message:"L'API Render est joignable, mais le secret ne correspond pas. Vérifie les deux valeurs sans les partager."},502);
        }
        if (!tokenAccepted) {
          return json({ok:false,apiReachable:true,authentication:"inconclusive",httpStatus:authResponse.status,message:"L'API répond, mais le contrôle d'authentification n'a pas renvoyé la réponse attendue."},502);
        }
        return json({
          ok:true,
          apiReachable:true,
          authentication:"valid",
          queue:health.queue || "unknown",
          runner:health.runner || "unknown",
          mediaStorage:health.media_storage || "unknown",
          videoGeneration:health.video_generation || "unknown",
          message:"Connexion Cloudflare–Render validée. La génération vidéo reste désactivée tant que la file et le runner OpenMontage ne sont pas configurés."
        });
      } catch (error) {
        const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
        return json({ok:false,apiReachable:false,message:timedOut?"Délai dépassé lors du contact avec Render. Le service gratuit peut être en veille.":"Impossible de joindre l'API Render."},502);
      }
    }

    if (url.pathname.startsWith("/api/")) return json({error:"API route not implemented yet"},501);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("ELPRO AI STUDIO assets are not configured.",{status:503});
  }
};
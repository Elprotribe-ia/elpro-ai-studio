# ELPRO AI STUDIO

**Imaginez. Créez. Donnez vie.**

Base Cloudflare Workers de l'application ELPRO AI STUDIO.

## État actuel

- Interface de démarrage premium en français.
- Worker Cloudflare avec endpoint de diagnostic `/api/health`.
- Configuration D1 liée à `elpro-ai-studio-db`.
- Migration SQL initiale pour utilisateurs, offres, abonnements, paiements, crédits, projets et générations.
- Le secret `GEMINI_API_KEY` doit être ajouté dans Cloudflare > Worker > Settings > Variables and Secrets.

**Les générations vidéo payantes, l'authentification, les paiements et le stockage R2 ne sont pas encore activés.** Aucun bouton de génération ne doit annoncer une vidéo réellement produite tant que les adaptateurs, la file de tâches, les contrôles de crédits et les webhooks de paiement ne sont pas terminés.

## Déploiement Cloudflare

1. Connecter ce dépôt à Cloudflare Workers.
2. Build command : laisser vide.
3. Deploy command : `npx wrangler deploy`.
4. Appliquer la migration D1 : `npx wrangler d1 migrations apply elpro-ai-studio-db --remote`.
5. Ajouter le secret `GEMINI_API_KEY` dans les paramètres du Worker.
6. Vérifier `/api/health`.

## OpenMontage

OpenMontage est un moteur de production agentique distinct, sous licence **GNU AGPLv3**. Il ne se déploie pas directement comme un simple Worker Cloudflare : son exécution dépend d'un environnement serveur/desktop et d'outils système. L'intégration prévue est une passerelle de tâches entre le Worker Cloudflare et un service OpenMontage hébergé séparément. Avant toute mise en production ou modification distribuée, respecter les obligations AGPLv3 et faire vérifier le montage juridique.

Dépôt amont : https://github.com/OpenMontageInc/OpenMontage

## Sécurité et coûts

- Ne jamais committer de clé API ni de fichier `.env`.
- Les clés fournisseur restent dans les secrets Cloudflare.
- Une clé Gemini configurée ne signifie pas que la génération vidéo est disponible.
- Les appels aux fournisseurs vidéo peuvent être payants. Aucun appel payant ne doit être déclenché sans affichage du coût estimé et confirmation explicite.

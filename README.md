# ELPRO AI STUDIO

**Imaginez. Créez. Donnez vie.**

Base Cloudflare Workers de l'application ELPRO AI STUDIO.

## État actuel

- Interface premium en français avec accès à ELPRO AI ASSISTANT.\n- Assistant multi-spécialistes avec sélection automatique des agents.\n- Terminal intégré limité à un espace de fichiers privé (commandes de gestion de fichiers, sans shell système).\n- API Gemini côté serveur ; la clé reste dans un secret Cloudflare.
- Worker Cloudflare avec endpoint de diagnostic `/api/health`.
- Configuration D1 liée à `elpro-ai-studio-db`.
- Migrations SQL pour comptes, abonnements, paiements, crédits, projets, générations et espace de travail de l'assistant.
- Le secret `GEMINI_API_KEY` doit être ajouté dans Cloudflare > Worker > Settings > Variables and Secrets.

**La génération vidéo réelle, le runner système isolé, les paiements en production et le stockage R2 ne sont pas encore activés.** L'assistant texte nécessite le secret Gemini. Aucun bouton de génération ne doit annoncer une vidéo réellement produite tant que les adaptateurs, la file de tâches, les contrôles de crédits et les webhooks de paiement ne sont pas terminés.

## Déploiement Cloudflare

1. Connecter ce dépôt à Cloudflare Workers.
2. Build command : laisser vide.
3. Deploy command : `npx wrangler deploy`.
4. Appliquer la migration D1 : `npx wrangler d1 migrations apply elpro-ai-studio-db --remote`.
5. Ajouter le secret `GEMINI_API_KEY` dans les paramètres du Worker.\n6. Appliquer également la migration `0002_assistant_workspace.sql` avant d'utiliser le terminal intégré.
7. Vérifier `/api/health` puis ouvrir `/assistant.html` après connexion.

## OpenMontage

OpenMontage est un moteur de production agentique distinct, sous licence **GNU AGPLv3**. Il ne se déploie pas directement comme un simple Worker Cloudflare : son exécution dépend d'un environnement serveur/desktop et d'outils système. L'intégration prévue est une passerelle de tâches entre le Worker Cloudflare et un service OpenMontage hébergé séparément. Avant toute mise en production ou modification distribuée, respecter les obligations AGPLv3 et faire vérifier le montage juridique.

Dépôt amont : https://github.com/OpenMontageInc/OpenMontage

## Sécurité et coûts

- Ne jamais committer de clé API ni de fichier `.env`.
- Les clés fournisseur restent dans les secrets Cloudflare.
- Une clé Gemini configurée ne signifie pas que la génération vidéo est disponible.
- Les appels aux fournisseurs vidéo peuvent être payants. Aucun appel payant ne doit être déclenché sans affichage du coût estimé et confirmation explicite.
\n## ELPRO AI ASSISTANT\n\nL'assistant utilise une sélection automatique de spécialistes (architecture, frontend, backend, débogage, base de données, sécurité, tests, recherche, création, automatisation et gestion de projet). Cette première intégration coordonne leurs rôles dans une requête Gemini unique ; elle ne prétend pas lancer onze modèles indépendants.\n\nLe terminal actuel est un espace de fichiers privé persistant dans D1, avec une liste de commandes autorisées. Il n'exécute pas de commandes OS, scripts arbitraires ou installations de paquets. Un futur runner de build devra être séparé, isolé par espace de travail et contrôlé par autorisations.\n
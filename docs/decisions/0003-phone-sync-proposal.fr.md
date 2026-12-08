# 0003 — Synchro avec le téléphone, sans compte (PROPOSITION, pas encore validée)

Statut : **proposé**. Rien n'est codé. Une fois les choix validés, ce document deviendra l'ADR
définitive (en anglais, comme les autres) et le travail suivra les étapes de la fin.

## Ce qu'on veut

- Une appli téléphone reliée à Atlas OS **sans création de compte**.
- Appairage **une seule fois** : Atlas OS affiche un QR code, le téléphone le scanne.
- Le calendrier planifié est **copié sur le téléphone** et y reste : PC éteint, il reste
  consultable avec « dernière synchro il y a X ».
- Dès que le PC est rallumé et joignable, **resynchro automatique**, dans un seul sens :
  **PC → téléphone**.
- Les **notifications du jour** sont programmées **sur le téléphone** : elles sonnent PC éteint.
- Des **widgets** d'écran d'accueil montrent le calendrier.
- Les projets **verrouillés** ne vont jamais sur le téléphone (même règle que l'ICS).

## Ce qui est déjà prêt côté PC (partie 1)

`exportablePlan()` (`src/domain/plan-export.ts`) produit exactement ce que le téléphone doit
recevoir : blocs planifiés, échéances, rappels, noms et couleurs des projets, **sans les projets
verrouillés**, filtré côté serveur. Le téléphone recevra un « paquet » construit par cette fonction :
aucune deuxième règle de confidentialité à maintenir.

## Les options de transport

|                               | A. Même Wi-Fi (direct)                                      | B. Relais léger                                                               | C. Dossier synchronisé (Syncthing)                                                  |
| ----------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Principe                      | Le téléphone interroge le PC sur le réseau local            | Le PC dépose un paquet chiffré sur un petit serveur, le téléphone le récupère | Le PC écrit un fichier chiffré dans un dossier que Syncthing copie sur le téléphone |
| Compte / serveur              | Aucun                                                       | Un serveur à faire tourner (par qui ? coût, disponibilité, confiance)         | Aucun compte, mais Syncthing à installer et configurer sur les deux appareils       |
| 100 % local                   | **Oui**                                                     | Non : les données (chiffrées) transitent par un tiers                         | Oui (pair à pair ; relais Syncthing chiffrés si hors réseau)                        |
| Hors du domicile (4G)         | Non : synchro au retour sur le même Wi-Fi                   | Oui                                                                           | Oui si les deux appareils sont allumés en même temps                                |
| Simplicité pour l'utilisateur | **Scanner un QR, c'est tout**                               | Scanner un QR                                                                 | Installer une 2ᵉ appli, partager un dossier, donner l'accès au dossier              |
| Android                       | Bon (découverte mDNS, réseau local autorisé)                | Bon                                                                           | Appli « Syncthing-Fork » (l'appli officielle Android est arrêtée depuis fin 2024)   |
| iOS                           | Bon, avec l'autorisation « Réseau local » demandée une fois | Bon                                                                           | Faible : seulement via Möbius Sync (payant), synchro en arrière-plan très limitée   |
| Complexité de code            | Moyenne                                                     | Moyenne + un service à héberger et maintenir                                  | Élevée (accès aux fichiers d'une autre appli sur iOS/Android)                       |

## Recommandation

**A. Même Wi-Fi, en direct**, avec un format de paquet **indépendant du transport** et
**chiffré de bout en bout**. C'est la seule option qui garde intact l'argument « 100 % local,
sans compte, sans serveur », et la plus simple pour l'utilisateur (un QR, rien d'autre).

La limite (pas de synchro hors du Wi-Fi de la maison) est acceptable pour un calendrier : le
téléphone garde la dernière copie, affiche « dernière synchro il y a X », et ses notifications
sonnent quand même. Comme le paquet est déjà chiffré, un **relais B auto-hébergeable** pourra être
ajouté plus tard, en option, sans rien changer côté téléphone.

## Comment ça marche (option A)

### Appairage (une fois)

1. Atlas OS › Réglages › Téléphone › « Appairer un téléphone » affiche un QR valable 5 minutes.
2. Le QR contient : identifiant du PC, nom du PC, adresses locales et port, et une **clé secrète
   de 32 octets** propre à ce téléphone. Le scan du QR est le canal sûr (il faut être devant l'écran).
3. Le téléphone se présente au PC en prouvant qu'il a la clé (HMAC) ; le PC l'ajoute à la liste
   des appareils appairés, **révocable** à tout moment depuis Atlas OS.

### Synchro (PC → téléphone, automatique)

- Un petit serveur dédié tourne dans l'application de bureau (processus Electron), **séparé** du
  serveur de l'appli qui reste lié à 127.0.0.1. Il n'expose qu'**une** ressource en lecture seule :
  `GET /phone/v1/bundle`, et seulement quand au moins un téléphone est appairé.
- Le paquet (quelques Ko) est construit par `exportablePlan()` sur les 14 à 28 prochains jours,
  puis **chiffré et authentifié** (XChaCha20-Poly1305) avec la clé du téléphone. Même sur un Wi-Fi
  partagé, personne d'autre ne peut le lire ni le falsifier ; le HTTPS n'est alors pas nécessaire.
- Le PC s'annonce sur le réseau (mDNS `_atlas-os._tcp`) : si son adresse IP change, le téléphone
  le retrouve sans nouvel appairage.
- Le téléphone interroge le PC à l'ouverture de l'appli, au retour sur le Wi-Fi, et
  périodiquement en arrière-plan. Réponse « rien de nouveau » (304) si le plan n'a pas changé.
- Le PC ne peut pas « pousser » vers le téléphone sans passer par Google (FCM) ou Apple (APNs),
  donc par un compte et un serveur : on reste en **tirage par le téléphone**.

### Sur le téléphone

- La dernière copie est gardée en local (SQLite) : consultable PC éteint, avec
  « dernière synchro il y a X » (et un avertissement si elle date de plus de 24 h).
- À chaque synchro, l'appli **programme localement** les notifications des prochains jours
  (début de chaque bloc, échéances, rappels) : elles sonnent même PC éteint, même sans réseau.
- Les **widgets** lisent la même copie locale : « maintenant / ensuite » et la journée.

## Limites Android et iOS (à connaître avant de coder)

**Android**

- Tâches de fond (WorkManager) : au mieux toutes les **15 min**, souvent plus en mode Doze ;
  certains fabricants (Xiaomi, Huawei, Samsung…) tuent les applis en arrière-plan : la synchro se
  fera alors surtout à l'ouverture.
- Notifications : autorisation à demander (Android 13+). Pour une heure exacte, `USE_EXACT_ALARM`
  est permis aux applis d'agenda (règle Google Play) ; sinon les alarmes peuvent glisser de
  quelques minutes.
- Widgets : mis à jour par l'appli après chaque synchro ; rafraîchissement automatique minimal de
  30 min.
- Distribution sans compte côté utilisateur : APK sur GitHub et F-Droid possibles.

**iOS**

- Autorisation « Réseau local » demandée une fois (iOS 14+), à expliquer à l'utilisateur.
- L'arrière-plan (Background App Refresh) **n'est pas garanti** : iOS décide quand, peut attendre
  des heures, et le coupe en mode économie d'énergie. Sur iPhone, la resynchro « automatique »
  sera surtout **à l'ouverture de l'appli** et quand iOS l'accorde. On ne pourra pas promettre
  mieux sans serveur de push.
- **64 notifications locales** en attente au maximum : on programme une fenêtre glissante
  (2 à 3 jours), renouvelée à chaque ouverture ou synchro.
- Widgets (WidgetKit) : budget de rafraîchissements limité par jour, pas d'accès réseau ; on
  fournit à l'avance une « timeline » de la journée, donc le widget reste juste sans se rafraîchir.
- Publier sur l'App Store demande un compte développeur Apple (99 €/an) **au mainteneur du
  projet**, pas à l'utilisateur.

## Choix technique pour l'appli

**React Native (Expo, mode « prebuild »)** en TypeScript : même langage qu'Atlas OS, ce qui permet
de partager les types et le format du paquet, et de garder la communauté sur une seule
technologie. Les widgets demandent du code natif dans tous les cas (Kotlin/Glance sur Android,
Swift/WidgetKit sur iOS), ajouté par des modules Expo. Écartés : une PWA (pas de widgets,
notifications iOS dépendantes d'un serveur de push), deux applis natives séparées (deux bases de
code à maintenir), Flutter (un 3ᵉ langage dans le projet).

## Étapes proposées

1. **PC — le paquet** : format versionné (`phone-bundle v1`) construit par `exportablePlan()`,
   chiffrement, tests (dont « aucun projet verrouillé dans le paquet »).
2. **PC — appairage et serveur local** : QR code dans les Réglages, liste des téléphones et
   révocation, serveur `/phone/v1` dans Electron, annonce mDNS, règle de pare-feu Windows (une
   autorisation demandée une fois). Option : garder Atlas OS dans la zone de notification à la
   fermeture, pour que le PC reste joignable.
3. **Appli Android d'abord** : scan du QR, synchro, vue jour/semaine, « dernière synchro il y a X »,
   notifications locales.
4. **Widgets Android**, puis **appli iOS + WidgetKit**.
5. Plus tard, en option : relais auto-hébergeable pour synchroniser hors du Wi-Fi.

## Questions à trancher avant de coder

1. Valides-tu l'option A (même Wi-Fi) comme base, avec le relais en option pour plus tard ?
2. React Native (Expo) te convient-il, et Android d'abord ?
3. L'appli téléphone vit-elle dans ce dépôt (`mobile/`) ou dans un dépôt séparé ?
4. Quand Atlas OS est fermé, doit-il rester actif dans la zone de notification pour que le
   téléphone puisse se synchroniser ?
5. Notifications : au début de chaque bloc, ou X minutes avant ? Faut-il aussi un résumé du matin ?

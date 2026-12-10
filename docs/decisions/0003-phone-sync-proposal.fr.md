# 0003 — Synchro avec le téléphone, sans compte

Statut : **décisions prises, découpage en attente de validation**. Rien n'est codé. Une fois le
découpage validé, ce document deviendra l'ADR définitive (en anglais, comme les autres).

## Ce qu'on veut

- Une appli téléphone reliée à Atlas OS **sans création de compte**.
- Appairage **une seule fois** : Atlas OS affiche un QR code, le téléphone le scanne.
- Le calendrier planifié est **copié sur le téléphone** et y reste : PC éteint, il reste
  consultable avec « dernière synchro il y a X ».
- Dès que le PC est rallumé et joignable, **resynchro automatique**, dans un seul sens :
  **PC → téléphone**.
- Un **rappel du matin** avec le plan du jour, programmé **sur le téléphone** : il sonne PC éteint.
- Des **widgets** d'écran d'accueil montrent le calendrier.
- Les projets **verrouillés** ne vont jamais sur le téléphone (même règle que l'ICS).

## Décisions (validées le 2026-12-08)

| #   | Sujet          | Décision                                                                                                                                      |
| --- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Transport      | **Synchro directe sur le même Wi-Fi.** Pas de compte, pas de serveur.                                                                         |
| 2   | Technologie    | **React Native, Android uniquement pour l'instant.** Distribution : **APK dans les releases GitHub**.                                         |
| 3   | Dépôt          | **Dépôt séparé** pour l'appli téléphone (`atlas-os-mobile`), pour garder celui d'Atlas OS propre.                                             |
| 4   | Atlas OS fermé | **Reste actif dans la zone de notification** pour pouvoir synchroniser, **avec une option pour le désactiver**. Voir l'adaptation ci-dessous. |
| 5   | Notifications  | **Un rappel le matin** avec le plan du jour, **à l'heure réglable**, programmé sur le téléphone.                                              |

### Adaptation de la décision 4 : un mode « veille » léger

Garder l'application entière ouverte en arrière-plan entrerait en conflit avec ce que fait déjà
Atlas OS :

- Le dossier de données peut être partagé entre plusieurs PC par un dossier cloud (OneDrive,
  Dropbox, Syncthing…). Tant qu'Atlas OS est ouvert, il garde un **verrou** sur ce dossier
  (`electron/device-lock.cjs`, renouvelé toutes les 30 s) et ne le libère qu'en quittant. Une
  appli qui ne quitte jamais garderait le verrou en permanence : l'autre PC serait toujours
  averti « données ouvertes ailleurs » et passerait en lecture seule.
- La base de données resterait ouverte en permanence dans ce dossier cloud, ce que le verrou cherche
  justement à éviter.

Proposition : quand on ferme la fenêtre, Atlas OS passe en **veille légère** dans la zone de
notification :

1. il prépare une dernière copie chiffrée du planning pour chaque téléphone appairé (le « paquet »,
   voir plus bas) ;
2. il **arrête la base de données et libère le verrou**, exactement comme s'il quittait ;
3. il ne garde qu'un **tout petit serveur** qui ne fait qu'une chose : remettre ce paquet aux
   téléphones appairés.

Effet pour toi : le téléphone se synchronise PC allumé, même fenêtre fermée. La seule limite : en
veille, le planning n'est pas recalculé. Le paquet contient déjà les 28 prochains jours, donc le
téléphone affiche quand même le bon jour. En revanche, une tâche non faite la veille n'est replacée
qu'à la prochaine ouverture d'Atlas OS. L'option « Rester actif à la fermeture » (activée par défaut,
désactivable dans les Paramètres) fait simplement quitter Atlas OS comme aujourd'hui.

## Les options de transport (rappel)

|                       | A. Même Wi-Fi (retenu)                    | B. Relais léger            | C. Dossier synchronisé (Syncthing)                              |
| --------------------- | ----------------------------------------- | -------------------------- | --------------------------------------------------------------- |
| Compte / serveur      | Aucun                                     | Un serveur à faire tourner | Aucun compte, mais Syncthing à installer sur les deux appareils |
| 100 % local           | **Oui**                                   | Non                        | Oui                                                             |
| Hors du domicile (4G) | Non : synchro au retour sur le même Wi-Fi | Oui                        | Oui si les deux appareils sont allumés en même temps            |
| Simplicité            | **Scanner un QR, c'est tout**             | Scanner un QR              | Installer une 2ᵉ appli, partager un dossier                     |

Comme le paquet est chiffré de bout en bout, un relais auto-hébergeable (B) pourra être ajouté plus
tard sans rien changer à l'appli téléphone.

## Comment ça marche

### Le paquet (le contrat entre les deux dépôts)

- Construit par `exportablePlan()` (`src/domain/plan-export.ts`) : blocs planifiés des 28 prochains
  jours, échéances, rappels, noms et couleurs des projets, **sans les projets verrouillés**.
- Format JSON versionné (`atlas-phone-bundle/1`), chiffré et authentifié (ChaCha20-Poly1305,
  RFC 8439) avec la clé propre au téléphone, grâce au module `crypto` déjà présent dans Node : aucune
  dépendance ajoutée.
- Deux dépôts séparés ne partagent pas de code : le format est donc décrit dans **une spécification
  écrite** ([`docs/PHONE-BUNDLE.md`](../PHONE-BUNDLE.md) dans le dépôt Atlas OS), avec des **vecteurs de test** (un paquet
  d'exemple et sa clé) que les deux dépôts vérifient dans leurs tests. C'est ce qui garantit
  qu'ils restent compatibles.

### Appairage (une fois)

1. Atlas OS › Paramètres › Téléphone › « Appairer un téléphone » affiche un QR valable 5 minutes.
2. Le QR contient : identifiant et nom du PC, adresses locales et port, et une **clé secrète de
   32 octets** propre à ce téléphone. Scanner le QR, c'est la preuve d'être devant l'écran.
3. Le téléphone se présente au PC en prouvant qu'il a la clé ; le PC l'ajoute à la liste des
   téléphones appairés, **révocable** depuis Atlas OS.

### Synchro (PC → téléphone, automatique)

- Un petit serveur dédié tourne dans le processus Electron, **séparé** du serveur de l'appli qui
  reste lié à 127.0.0.1 (toute la sécurité actuelle repose là-dessus : `src/server/local-owner.ts`).
  Il n'expose que `POST /phone/v1/pair` et `GET /phone/v1/bundle`, et seulement s'il y a un
  téléphone appairé ou un appairage en cours.
- Si l'adresse IP du PC change, le téléphone le retrouve sans nouvel appairage : il interroge
  `GET /phone/v1/hello` sur les adresses de son sous-réseau et garde celle qui répond avec
  l'identifiant du PC reçu dans le QR (pas de mDNS : voir P3).
- Le téléphone demande le paquet à l'ouverture de l'appli, au retour sur le Wi-Fi, et en
  arrière-plan toutes les 15 min environ (WorkManager). Réponse « rien de nouveau » si le plan n'a
  pas changé.

### Sur le téléphone

- La dernière copie est gardée en local : consultable PC éteint, avec « dernière synchro il y a X »
  (et un avertissement si elle date de plus de 24 h).
- **Rappel du matin** : à chaque synchro, l'appli programme localement le rappel des 7 prochains
  jours, à l'heure choisie, avec le plan de chacun de ces jours. Il sonne PC éteint et sans réseau.
- **Widgets** : ils lisent la même copie locale (la journée, « maintenant / ensuite »).

## Limites Android à connaître

- Arrière-plan : au mieux toutes les **15 min**, souvent plus en mode Doze ; certains fabricants
  (Xiaomi, Huawei, Samsung…) tuent les applis en arrière-plan. Dans ce cas, la synchro se fait
  surtout à l'ouverture de l'appli. Le rappel du matin, lui, est déjà programmé et sonne quand même.
- Rappel à l'heure exacte : `USE_EXACT_ALARM` est accordé d'office à un APK installé hors Play Store
  (la restriction Play Store ne s'applique pas). Autorisation des notifications à demander une
  fois (Android 13+).
- Android bloque le HTTP non chiffré par défaut : il faut l'autoriser pour les adresses du réseau
  local seulement. Le contenu est de toute façon chiffré de bout en bout.
- Un Wi-Fi avec « isolation des clients » (Wi-Fi invité, réseau d'entreprise) empêche le téléphone
  de voir le PC : la synchro ne marche que sur un réseau domestique classique.
- APK hors Play Store : il faut autoriser l'installation depuis le navigateur. Les mises à jour
  doivent être **signées avec la même clé** : cette clé est à garder précieusement (secret GitHub
  Actions + sauvegarde), sinon il faudra désinstaller et réappairer.
- Pare-feu Windows : il demandera une fois d'autoriser Atlas OS sur le réseau privé.

## Étapes (chacune courte et testable seule)

Ordre proposé. Chaque étape est une PR séparée, testée avant d'être présentée, et je ne commence la
suivante qu'après ton feu vert.

### Côté PC (dépôt `atlas-os`)

**P1 — Le paquet.** ✅ Fait. Format `atlas-phone-bundle/1` construit par `exportablePlan()`, chiffrement,
spécification `docs/PHONE-BUNDLE.md` et vecteurs de test. Rien de visible.
_Test : tests unitaires. Aucun projet verrouillé dans le paquet ; il se déchiffre avec la bonne clé
et est refusé s'il est modifié ou si la clé est mauvaise._

**P2 — Appairage par QR code.** ✅ Fait ([`docs/PHONE-PAIRING.md`](../PHONE-PAIRING.md)). Liste des téléphones (nouvelle table), écran Paramètres ›
Téléphone avec le QR (valable 5 min, à usage unique) et la révocation.
_Test : tests unitaires et d'API, et à l'écran : le QR s'affiche, expire, et un téléphone révoqué
disparaît._

**P3 — Le serveur local du téléphone.** ✅ Fait. Adaptation : pas de mDNS (il faudrait embarquer une dépendance native hors de l'appli) ; le téléphone retrouve le PC par un `hello` signé, sur son sous-réseau ou à une adresse saisie à la main (affichée dans Paramètres › Téléphone). Le serveur ne répond qu'aux téléphones appairés (et, pendant les 5 minutes d'un QR affiché, à l'appairage) ; tout le reste reçoit le même « introuvable ». Petit serveur dans Electron (`/phone/v1/pair` et
`/phone/v1/bundle`), annonce mDNS, règle de pare-feu.
_Test : un petit script « faux téléphone », fourni dans le dépôt, s'appaire avec le contenu d'un QR
et récupère le paquet depuis un autre appareil du Wi-Fi. Une clé révoquée ou fausse est refusée._

**P4 — La veille légère.** ✅ Fait. À la fermeture : paquet préparé, base arrêtée, verrou libéré, petit
serveur seul dans la zone de notification ; option pour la désactiver.
_Test : fenêtre fermée, le verrou est libéré (un 2ᵉ PC ouvre normalement) et le « faux téléphone »
reçoit toujours le paquet ; option désactivée, Atlas OS quitte comme aujourd'hui._

### Côté téléphone (dépôt `atlas-os-mobile`)

**M1 — Squelette et APK.** Projet React Native, CI GitHub qui construit un APK signé à chaque
release, et un faux PC (petit serveur de démonstration) pour tester sans Atlas OS.
_Test : l'APK s'installe depuis la page de release et s'ouvre._

**M2 — Appairage.** Scan du QR, la clé est gardée dans le stockage sécurisé d'Android
(Keystore), le PC est reconnu.
_Test : contre le faux PC, puis contre Atlas OS (P2 + P3)._

**M3 — Synchro.** Récupération et déchiffrement du paquet : à l'ouverture, au retour sur le
Wi-Fi, en arrière-plan ; retrouve le PC si son IP change (mDNS).
_Test : on change l'ordre des projets sur le PC, le téléphone le reflète en quelques secondes à
l'ouverture._

**M4 — Affichage hors ligne.** Vue du jour et de la semaine depuis la copie locale, « dernière
synchro il y a X », avertissement au-delà de 24 h.
_Test : mode avion ou PC éteint, l'appli affiche toujours le planning et le bon délai._

**M5 — Rappel du matin.** Heure réglable, programmé localement pour 7 jours, reprogrammé à
chaque synchro.
_Test : heure réglée 2 minutes plus tard, PC éteint, téléphone en mode avion : le rappel sonne
avec le plan du jour._

**M6 — Widgets.** Widget « aujourd'hui » (et « maintenant / ensuite »), mis à jour après chaque
synchro et au changement de jour, écrits en React Native (`react-native-android-widget`), sans
code Kotlin à maintenir.
_Test : le widget sur l'écran d'accueil montre le plan et se met à jour après une synchro._

Ordre : P1 → P2 → P3 → M1 → M2 → M3 → M4 → M5 → P4 → M6. P4 vient tard : la synchro est
d'abord vérifiée Atlas OS ouvert, puis étendue à la veille.

## Points d'attention (règles du dépôt)

- `CLAUDE.md` fait de l'artefact Claude Design la référence visuelle et interdit d'ajouter un
  élément absent de l'artefact de sa propre initiative. L'écran **Paramètres › Téléphone** et
  l'icône de la **zone de notification** n'y sont pas : ils sont ajoutés parce que tu les as
  demandés, dans le style existant des Paramètres, sans toucher aux 10 entrées de la barre
  latérale.
- Nouvelles dépendances prévues côté PC : génération de QR code (`qrcode`), mDNS
  (`bonjour-service`). Le chiffrement n'en demande aucune (module `crypto` de Node). Chacune sera justifiée dans sa PR.

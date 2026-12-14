[English](DESKTOP.md) · **Français**

# Atlas OS — application de bureau (Windows)

Atlas OS est livré comme un programme Windows installable, construit avec Electron et
electron-builder. L'application est le même code que la version web : la coquille de bureau démarre
le serveur construit sur ce PC uniquement et ouvre une fenêtre dessus. Rien n'est envoyé sur
Internet.

## Commandes

| Commande                | Ce qu'elle fait                                                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run electron:dev`  | Développement : lance `next dev` et une fenêtre Electron dessus (outils de développement disponibles). Utilise le dossier `data/` du projet.                                            |
| `npm run build:server`  | Construit le serveur pour l'application de bureau (`.next/standalone`).                                                                                                                 |
| `npm run dist:dir`      | Construit le serveur, puis une application dépaquetée dans `release/win-unpacked` (vérification rapide, pas d'installateur).                                                            |
| `npm run dist:win`      | Construit le serveur, puis l'installateur Windows `release/Atlas-OS-Setup-<version>.exe` (NSIS).                                                                                        |
| `npm run dist:smoke`    | Lance deux fois l'application construite sur un dossier de données jetable et vérifie l'essentiel (fenêtre, version, base vide, création + conservation, Internet bloqué, pont Ollama). |
| `npm run electron:icon` | Redessine `build/icon.png` à partir de `src/app/icon.svg`.                                                                                                                              |

La version est le champ `version` de `package.json` (elle s'affiche dans la barre latérale et dans
les Paramètres).

## Où vivent les données

Tout ce que l'application garde est dans un dossier par utilisateur Windows : `%APPDATA%\Atlas OS`
(`C:\Users\<toi>\AppData\Roaming\Atlas OS`).

- `data\atlas-pgdata\` — la base de données (un PostgreSQL embarqué, PGlite). **Les documents du
  Coffre sont stockés dedans** (table `document_files`), donc un seul dossier contient tout.
- `data\atlas-pgdata.lock` — indique que la base est ouverte (supprimé à la fermeture).
- `logs\atlas-os.log` — ce que l'application et son serveur ont journalisé (aucun contenu personnel).
- le reste (`Cache`, `Local Storage`, …) — le cache propre à la fenêtre et les préférences de
  l'interface (thème, sons, mascotte, sessions du minuteur, choix de l'assistant).

L'installateur n'écrit que dans le dossier d'installation ; **désinstaller ou mettre à jour ne touche
jamais à `%APPDATA%\Atlas OS`**. Au premier lancement, la base est créée à partir de
`db/migrations` ; les données de démonstration publiques (`src/seed/neutral-fr.ts`) ne servent qu'au
développement et ne font jamais partie de l'application installée.

## Ce qui reste local

- Le serveur écoute sur `127.0.0.1` uniquement, sur un port libre choisi à chaque lancement, et
  exige un secret généré à chaque lancement que seule la fenêtre de l'application connaît
  (`ATLAS_DESKTOP_TOKEN`).
- La fenêtre bloque toute requête qui ne va pas vers ce PC. La seule exception est la vérification
  des mises à jour (voir Mises à jour), faite par l'application elle-même et jamais par une page.
- Les liens vers des pages web (par exemple la page de téléchargement d'Ollama) s'ouvrent dans le
  navigateur par défaut.
- L'assistant parle à l'Ollama de ce PC (`http://127.0.0.1:11434`) depuis le serveur de
  l'application (`/api/ollama/*`), donc pas de problème de CORS et aucune donnée ne quitte la machine.

## Premier lancement sous Windows

L'installateur **n'est pas encore signé numériquement**. Windows SmartScreen affichera « Windows a
protégé votre PC » (« Éditeur inconnu ») : choisis **Informations complémentaires → Exécuter quand
même**. Un certificat de signature est une étape ultérieure. Le pare-feu Windows peut demander une
fois s'il faut autoriser l'application : le serveur n'écoute que sur 127.0.0.1, tu peux donc
refuser.

## Mises à jour

Les mises à jour automatiques utilisent `electron-updater` et le bloc `publish` de
`electron-builder.yml` (GitHub Releases). Le workflow de release (`.github/workflows/release.yml`)
envoie, en plus de l'installateur, `latest.yml` et le fichier `.blockmap` : l'application lit
`latest.yml` pour connaître la dernière version.

- `electron/updater.cjs` vérifie au lancement (après 15 s), puis toutes les 4 heures, sauf si la
  personne l'a désactivé (`updater.json` dans le dossier de données). Rien n'est téléchargé ni
  installé sans clic : « Télécharger », puis « Redémarrer et installer ». `%APPDATA%\Atlas OS` n'est
  jamais touché.
- La page y accède par `window.atlasDesktop.updates` (`electron/preload.cjs`) ; le message est
  `src/components/shell/UpdateNotice.tsx`, les contrôles sont dans Paramètres → Langue et espace de
  travail.
- Règle réseau : une requête d'une page de la fenêtre ne peut aller que vers ce PC. Les requêtes de
  l'outil de mise à jour lui-même (faites par le processus principal, donc sans identifiant de page)
  peuvent aussi atteindre les hôtes de publication GitHub en `https://` et rien d'autre
  (`isUpdateRequest` dans `updater.cjs`, couvert par des tests).
- electron-updater voyage dans `resources/updater/node_modules` (`scripts/stage-updater.mjs`).
- Tester sans publier : servir un dossier contenant le nouvel installateur et `latest.yml` sur une
  adresse locale et lancer l'ancienne application avec `ATLAS_UPDATE_URL=http://127.0.0.1:<port>/`
  (adresses locales uniquement : tout autre hôte est refusé).
- Les erreurs sont des phrases, pas des codes : pas de connexion, aucune version publiée,
  téléchargement interrompu, fichier incomplet, ou vérification échouée ; les données de la personne
  ne sont jamais en danger.

## Mes données : sauvegardes, dossier de données, deux PC

**Paramètres → Mes données** (application de bureau) regroupe trois choses.

- **Export / import.** _Exporter mes données_ écrit un seul fichier `.atlasbackup` (un zip renommé) avec
  tout : `manifest.json` (version d'Atlas OS, date, nom de l'appareil, nombre d'éléments par catégorie),
  `database/pgdata.tar.gz` (toute la base : projets, tâches, notes, historique de travail, réglages et
  documents du Coffre avec leurs fichiers), `preferences.json` (thème, sons, mascotte, minuteur, choix de
  l'assistant) et une copie lisible de chaque fichier du Coffre dans `documents/`. _Importer_ vérifie
  d'abord le fichier (zip valide, manifeste, somme de contrôle, pas fait par une version plus récente,
  base lisible ; une base plus ancienne est migrée automatiquement), montre son contenu, puis propose
  **Fusionner** (ajoute ce qui manque ; la version la plus récente d'un élément commun l'emporte ; le tout
  en une seule transaction) ou **Remplacer** (irréversible depuis l'application, donc une confirmation
  explicite). Une **sauvegarde de sécurité** des données actuelles est toujours écrite avant, dans
  `<dossier de données>/sauvegardes/securite/`. Un remplacement se termine au prochain démarrage (deux
  renommages) ; les données précédentes restent à côté des nouvelles tant qu'elles n'ont pas démarré, et
  sont remises en place sinon.
- **Emplacement des données.** Le dossier de données est par défaut `%APPDATA%\Atlas OS` et peut être
  n'importe quel dossier, par exemple OneDrive, Google Drive, Dropbox ou Syncthing. Le choix est gardé
  dans `location.json` dans `%APPDATA%\Atlas OS` (il reste sur l'appareil). Au changement, les données
  sont _déplacées_ (copiées, vérifiées, puis retirées de l'ancien dossier), ou le dossier est _utilisé tel
  quel_ (un deuxième PC qui pointe vers un dossier déjà rempli) ; remplacer les données d'un dossier les
  met de côté, sans jamais les supprimer.
- **Sauvegarde automatique.** Un `.atlasbackup` par jour dans un dossier choisi
  (`AtlasOS-sauvegarde-auto-AAAA-MM-JJ`), en gardant les 7 plus récents. Seuls les fichiers qui suivent
  exactement ce nom sont jamais supprimés.

**Deux PC, un dossier.** Tant qu'Atlas OS est ouvert, il tient à jour `atlas.lock` dans le dossier de
données (nom de l'appareil, heure) toutes les 30 s et le supprime à la fermeture. Un verrou de moins de
2 minutes tenu par un autre appareil affiche _Atlas OS est déjà ouvert sur <appareil>_, avec _lecture
seule_ (une copie privée est ouverte, toute écriture est refusée), _forcer_ ou _quitter_. Un verrou plus
ancien est considéré comme abandonné. Si un autre appareil prend le verrou pendant que celui-ci est
ouvert, il propose de recharger. Les préférences sont recopiées dans `preferences.json` dans le dossier de
données, donc un deuxième PC a la même apparence.

**Limites connues.** La synchro cloud n'a pas été testée avec un vrai service (seulement des dossiers ordinaires). Le journal d'activité et les préférences ne sont pas fusionnés en mode Fusionner. Après un arrêt brutal le verrou reste actif jusqu'à 2 minutes. Tout reste 100 % local : aucun compte, aucun serveur.

## Calendrier : où s’affiche ton travail planifié

Les vues **Mois**, **Semaine** et **Jour** montrent tes échéances (couleur pleine), tes rappels
(pointillés) et le travail planifié pour toi (teinté, avec une barre de la couleur du projet et son
heure). Clique sur un bloc planifié pour ouvrir sa tâche. Il ne se glisse pas : change la tâche, son
échéance ou l’ordre des projets et le planning suit.

La vue **Planning** liste le même planning jour par jour, avec la raison de chaque tâche. Le planning
commence aujourd’hui et couvre 28 jours. Un projet verrouillé (cadenas) reste visible dans
**Planning** seulement, marqué d’un cadenas : il n’est ni dans Mois, Semaine ou Jour, ni dans le
fichier .ics, ni dans un agenda externe, ni sur le téléphone. Détails dans [PLANNING.md](PLANNING.md).

### Intensité des tâches

Chaque tâche est **légère**, **moyenne** (par défaut) ou **lourde** : tu la choisis dans la fiche de
la tâche, ou dans son formulaire. Par défaut le planning met au plus une tâche lourde par jour et
remplit le reste avec des légères et des moyennes ; tu changes ce nombre (ou retires la limite) dans
**Calendrier › Planning › Tes journées**. Les échéances passent avant : une tâche en retard, à rendre
ce jour-là, ou qui sinon raterait son échéance, dépasse la limite, et le plan le dit sous son nom.
Seules les tâches lourdes et légères sont marquées dans le planning.

### Pas fini

**Pas fini**, dans la fiche d’une tâche ou sur sa ligne dans le **Planning**, garde une note pour la
prochaine fois (où tu en es, la prochaine étape) et le temps qu’il reste. Le temps proposé est
l’effort de la tâche (1 h si elle n’en a pas) moins ce que le minuteur et le chronomètre ont mesuré
dessus ; tu le changes comme tu veux. La tâche quitte aujourd’hui et revient au prochain jour
travaillé, marquée **Reprise**, avec sa note à côté, avant l’ordre habituel des projets (le travail en
retard et les échéances passent toujours d’abord). Comme le planning est recalculé, le temps libéré
aujourd’hui est rempli avec autre chose. **Retirer la note** remet la tâche comme avant. La note d’un
projet verrouillé ne part jamais sur le téléphone ni dans le fichier .ics ; celles des autres projets,
oui, avec leur tâche. Les agendas externes ne reçoivent jamais les notes.

**Depuis le téléphone** (appli 1.0 ou plus récente) : le téléphone envoie « Pas fini » à la synchro
suivante, quand Atlas OS est ouvert, et la fenêtre le signale. Si tu l’avais aussi modifié sur le PC
entre-temps, rien n’est perdu : les deux notes et les deux temps sont gardés dans la note, et le plus
récent compte pour le planning. Une tâche terminée ou supprimée entre-temps n’est pas rouverte ; la
note et le temps sont rangés dessus.

## Téléphone : fermer la fenêtre (veille légère)

Tant qu’au moins un téléphone est appairé, fermer la fenêtre ne quitte pas : Atlas OS laisse une
petite icône près de l’horloge pour que le téléphone puisse encore se synchroniser. Avant cela, il
prépare la copie chiffrée du planning de chaque téléphone, **arrête la base de données et libère le
verrou du dossier de données**, exactement comme s’il quittait. Seul le petit serveur du téléphone
reste.

- Le planning n’est **pas recalculé** en veille : une tâche non faite n’est replacée qu’à la
  prochaine ouverture d’Atlas OS. La copie couvre 28 jours.
- La copie préparée reste en mémoire seulement. Si le dossier de données est ouvert ailleurs (un
  autre PC), elle est abandonnée et Atlas OS quitte.
- Rouvre Atlas OS depuis l’icône, ou en le lançant comme d’habitude. **Quitter Atlas OS** (icône ou
  menu Fichier) le ferme pour de bon.
- Pour quitter à la fermeture de la fenêtre, désactive **Paramètres › Téléphone › Rester disponible
  quand la fenêtre est fermée**. Sans téléphone appairé, fermer la fenêtre quitte toujours.

## Autres plateformes

`electron-builder.yml` contient des blocs `mac` et `linux` commentés, et le code de la coquille
distingue déjà `process.platform` (menu). Il suffit d'ajouter le bloc, une icône `.icns` sur macOS,
et un script `dist:mac` / `dist:linux`.

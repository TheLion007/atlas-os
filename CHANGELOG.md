# Changelog

Versions are listed newest first. Each entry is in English, then in French.
Les versions sont listées de la plus récente à la plus ancienne. Chaque entrée est en anglais, puis en français.

## 1.6.1 — 2026-12-17 — Fix: "Could not load your data" after an update / Correctif : « Impossible de charger vos données » après une mise à jour

### English

- **Fixed:** after an update, the new server could start while the old one was still stopping. The
  first opening of the database was refused and that refusal was kept until restart: nothing loaded
  and every import was refused. A refused opening is now tried again on the next request.
- No data is changed; no migration.

### Français

- **Corrigé :** après une mise à jour, le nouveau serveur pouvait démarrer pendant que l'ancien
  s'arrêtait encore. La première ouverture de la base était refusée et ce refus restait jusqu'au
  redémarrage : rien ne se chargeait et tout import était refusé. Une ouverture refusée est
  maintenant retentée à la requête suivante.
- Aucune donnée n'est modifiée ; pas de migration.

## 1.6.0 — 2026-12-15 — "Done" from the phone / « Terminé » depuis le téléphone

### English

- **Done from the phone** (phone app 1.0.1): a task finished on the phone is closed on the PC at the
  next sync, and the work journal counts it.
- The phone now also learns which tasks were finished today, so a finished task stays in its day
  instead of being replaced by a new one.
- This version adds a database migration: **back up first** (Settings › My data › Export my data).

### Français

- **« Terminé » depuis le téléphone** (appli 1.0.1) : une tâche terminée sur le téléphone est close sur
  le PC à la synchro suivante, et le journal de travail la compte.
- Le téléphone apprend aussi quelles tâches ont été terminées aujourd'hui : une tâche terminée reste
  dans sa journée au lieu d'être remplacée par une nouvelle.
- Cette version ajoute une migration de base : **fais une sauvegarde avant** (Paramètres › Mes
  données › Exporter mes données).

## 1.5.6 — 2026-12-14 — "Not finished" from the phone / « Pas fini » depuis le téléphone

### English

- **Not finished from the phone** (phone app 1.0): the phone's note and time left reach the task at
  the next sync, and the plan picks it up again. A change made on both sides keeps both.
- This version adds a database migration: **back up first** (Settings › My data › Export my data).

### Français

- **« Pas fini » depuis le téléphone** (appli 1.0) : la note et le temps restant du téléphone arrivent
  sur la tâche à la synchro suivante, et le planning la reprend. Une modification faite des deux côtés
  garde les deux.
- Cette version ajoute une migration de base : **fais une sauvegarde avant** (Paramètres › Mes
  données › Exporter mes données).

## 1.5.5 — 2026-12-14 — Intensity and "Not finished" / Intensité et « Pas fini »

### English

#### Added

- **Task intensity**: light, medium (default) or heavy, chosen in the task's sheet. The plan puts at
  most one heavy task in a day (adjustable under **Calendar › Planning**), unless a deadline cannot
  wait, and says why when it goes over.
- **Not finished**: a button on a task and in the plan keeps a note for next time and the time left.
  The task comes back on your next working day, marked **Resuming**, with its note. Notes of locked
  projects never leave the computer.
- This version adds database migrations: **back up first** (Settings › My data › Export my data).

### Français

#### Ajouté

- **Intensité des tâches** : léger, moyen (par défaut) ou lourd, à choisir dans la fiche de la tâche.
  Le planning met au plus une tâche lourde par jour (réglable dans **Calendrier › Planning**), sauf
  si une échéance ne peut pas attendre, et dit pourquoi quand il dépasse.
- **Pas fini** : un bouton sur une tâche et dans le planning garde une note pour la prochaine fois et
  le temps restant. La tâche revient au prochain jour travaillé, marquée **Reprise**, avec sa note.
  Les notes des projets verrouillés ne quittent jamais l’ordinateur.
- Cette version ajoute des migrations de la base : **fais d’abord une sauvegarde** (Paramètres › Mes
  données › Exporter mes données).

## 1.5.0 — 2026-12-12 — Time worked on the phone / Le temps travaillé sur le téléphone

### English

#### Added

- The phone also receives the tasks that do not fit in the coming days, for its “Not fitting yet” list.
  Locked projects are not in it.
- Work sessions timed on a paired phone (timer or stopwatch) come back to the PC and join the
  Timer’s list.

### Français

#### Ajouté

- Le téléphone reçoit aussi les tâches qui ne rentrent pas dans les prochains jours, pour sa liste
  « Ne rentre pas encore ». Les projets verrouillés n’y sont pas.
- Les séances chronométrées sur un téléphone appairé (minuteur ou chronomètre) reviennent sur le PC
  et rejoignent la liste du Minuteur.

## 1.4.2 — 2026-12-10 — The planning in every Calendar view / Le planning dans toutes les vues du Calendrier

### English

#### Added

- **Your phone can sync with the window closed.** With a phone paired, closing the window leaves a
  small icon near the clock: the database is stopped and the data folder released, and your phone
  still gets the plan as it was when you closed. Open Atlas OS again from the icon; to quit on close
  as before, turn it off in **Settings › Phone**.

#### Fixed

- **The month, week and day views show your planned work.** The Calendar only showed deadlines and
  reminders there; they now also show what the **Planning** view placed, with its hours and project
  colour, in its own style (see the legend). It is the same calculation as the .ics file and the
  phone, never stored, and locked projects are not in it. The “Projects shown” list applies to it.
- **Phone sync works in the installed app.** The phone could pair, but every sync failed: the desktop
  app's encryption engine does not have the cipher the plan is sealed with (it was only tested outside
  the app). Nothing to do on the phone, and no need to pair again.

#### Security

- Third-party packages with known flaws updated (`tar`, `cross-spawn`, `undici`, `minimatch`). They are
  build and test tools: none is part of the installed app.

### Français

#### Ajouté

- **Ton téléphone se synchronise même fenêtre fermée.** Avec un téléphone appairé, fermer la fenêtre
  laisse une petite icône près de l’horloge : la base est arrêtée et le dossier de données libéré, et
  ton téléphone reçoit toujours le planning tel qu’il était à la fermeture. Rouvre Atlas OS depuis
  l’icône ; pour quitter à la fermeture comme avant, désactive-le dans **Paramètres › Téléphone**.

#### Corrigé

- **Les vues Mois, Semaine et Jour affichent ton travail planifié.** Le Calendrier n’y montrait que
  les échéances et les rappels ; elles montrent maintenant aussi ce que la vue **Planning** a placé,
  avec ses heures et la couleur du projet, dans un style à part (voir la légende). C’est le même calcul
  que le fichier .ics et le téléphone, jamais enregistré, et les projets verrouillés n’y sont pas. La
  liste « Projets affichés » s’y applique.
- **La synchro du téléphone marche dans l’appli installée.** Le téléphone s’appairait, mais chaque
  synchro échouait : le moteur de chiffrement de l’appli de bureau n’a pas l’algorithme qui scelle le
  planning (il n’avait été testé qu’en dehors de l’appli). Rien à faire sur le téléphone, pas besoin de
  l’appairer à nouveau.

#### Sécurité

- Paquets tiers ayant des failles connues mis à jour (`tar`, `cross-spawn`, `undici`, `minimatch`). Ce
  sont des outils de construction et de test : aucun n’est dans l’application installée.

## 1.4.1 — 2026-12-10 — A planning request points to the Calendar / Une demande de planning renvoie vers le Calendrier

### English

#### Before you update: make a backup

Open **Settings › My data › Export my data** and keep the `.atlasbackup` file. 1.4.1 itself does not
change the database; if you are coming from a version older than 1.4.0, the 1.4.0 migration is applied
the first time 1.4.1 opens your data.

#### Fixed

- The Assistant no longer creates a project when you ask for a planning (for example « fais un planning
  pour ce mois ci » became a project named « Ce mois ci »). It now sends you to **Calendar › Planning**,
  with an **Open the Calendar** button, and says how to adjust the plan: project order, each task's effort
  and deadline, and your work per day. Anything else you wrote with the request is still sorted.

### Français

#### Avant de mettre à jour : fais une sauvegarde

Ouvre **Paramètres › Mes données › Exporter mes données** et garde le fichier `.atlasbackup`. La 1.4.1
elle-même ne modifie pas la base de données ; si tu viens d’une version antérieure à la 1.4.0, la
migration de la 1.4.0 est appliquée la première fois que la 1.4.1 ouvre tes données.

#### Corrigé

- L’Assistant ne crée plus de projet quand tu demandes un planning (par exemple « fais un planning pour
  ce mois ci » devenait un projet « Ce mois ci »). Il te renvoie désormais vers **Calendrier › Planning**,
  avec un bouton **Ouvrir le Calendrier**, et explique comment le régler : ordre des projets, effort et
  échéance de chaque tâche, et charge de travail par jour. Le reste de ce que tu as écrit avec la demande
  est toujours trié.

## 1.4.0 — 2026-12-09 — Stopwatch, backup code to pair a phone / Chronomètre, code de secours pour appairer un téléphone

### English

#### Before you update: make a backup

This version **changes the database** (a small migration, applied automatically the first time 1.4.0
opens your data). Before updating, open **Settings › My data › Export my data** and keep the `.atlasbackup` file.

#### Stopwatch

- **Stopwatch.** The Timer screen now has a second mode next to the focus timer (which is unchanged, with its mandatory break): a stopwatch that counts up with no limit, to log your real hours. Choose "Stopwatch" before you start.
  - It attaches to a project and, if you like, a task, and records the real time when you stop it (in the project's tracking and the monthly review). You can edit a recorded duration by clicking it.
  - **Automatic breaks**, on by default: after 60 min of work (adjustable) counting stops for a 10 min break (adjustable). Pip, a notification and a countdown announce it. Skip the break, postpone it by 10 min, or turn automatic breaks off. Break time is never counted as work. When the break is over, the stopwatch waits for you to press Resume.
  - The time comes from timestamps, so it stays right if you close the window or the PC sleeps. After 8 hours, or if the app was closed or the PC asleep while it counted, Atlas OS asks when you really stopped instead of recording false time.

#### Pair a phone without the camera

- **Settings › Phone** now shows an **8-character backup code** next to the QR code, with a **New code** button. It leaves out 0, O, 1, I and L so it is easy to read out, and it is valid 5 minutes, for one phone, one code at a time.
- In the phone app, choose "Enter the code by hand", then type the code and this PC's address (shown below the QR code).
- **The code and the phone's key never travel over your Wi-Fi.** The phone and the PC use a password-based key exchange (CPace): someone listening to your network cannot try codes offline.
- **5 wrong tries block the code** (the QR code too): show a new one. The PC also pauses the address that failed for one minute.

#### Fixed

- A phone that types a backup code that has just expired is now told it has expired (for 10 minutes), instead of "code not found". Only a phone that knows the code is told; anyone else gets the same answer as when there is no code.
- In the phone app (separate download): when the PC's answer to a pairing is lost on the way and the app tries another address of the PC, it no longer ends on "this code was already used".
- No other bug fix in Atlas OS itself in this version.

#### Phone app (preview)

- The Atlas OS phone app (Android, **preview**) is published separately, as its own download. **Today it only pairs with your PC** (QR code or backup code); it does not show your plan yet. The plan arrives in a later version of the app. Pairing needs Atlas OS 1.4.0 for the backup code (the QR code works from 1.3.0).

### Français

#### Avant de mettre à jour : fais une sauvegarde

Cette version **modifie la base de données** (une petite migration, appliquée automatiquement la première fois que la 1.4.0 ouvre tes données). Avant de mettre à jour, ouvre **Paramètres › Mes données › Exporter mes données** et garde le fichier `.atlasbackup`.

#### Chronomètre

- **Chronomètre.** L’écran Minuteur a un second mode à côté du minuteur de concentration (inchangé, avec sa pause obligatoire) : un chronomètre qui compte vers le haut, sans limite, pour relever tes vraies heures. Choisis « Chronomètre » avant de démarrer.
  - Il se rattache à un projet et, si tu veux, à une tâche, et enregistre le temps réel à l’arrêt (dans le suivi du projet et le bilan mensuel). Un clic sur une durée enregistrée permet de la modifier.
  - **Pauses automatiques**, activées par défaut : après 60 min de travail (réglable) le chronomètre s’arrête de compter pour une pause de 10 min (réglable). Pip, une notification et un compte à rebours l’annoncent. Tu peux passer la pause, la reporter de 10 min ou désactiver les pauses automatiques. Le temps de pause n’est jamais compté comme travail. Quand la pause est finie, le chronomètre attend que tu appuies sur Reprendre.
  - Le temps est calculé à partir d’horodatages : il reste juste si tu fermes la fenêtre ou si le PC se met en veille. Après 8 heures, ou si l’appli était fermée ou le PC en veille pendant le comptage, Atlas OS te demande quand tu t’es vraiment arrêté·e au lieu d’enregistrer du temps faux.

#### Appairer un téléphone sans appareil photo

- **Paramètres › Téléphone** affiche maintenant un **code de secours de 8 caractères** à côté du QR code, avec un bouton **Nouveau code**. Il évite 0, O, 1, I et L pour se lire facilement à voix haute ; il est valable 5 minutes, pour un seul téléphone, un seul code à la fois.
- Dans l’appli du téléphone, choisis « Saisir le code à la main », puis tape le code et l’adresse de ce PC (affichée sous le QR code).
- **Le code et la clé du téléphone ne passent jamais par ton Wi-Fi.** Le téléphone et le PC utilisent un échange de clé à mot de passe (CPace) : quelqu’un qui écoute ton réseau ne peut pas essayer des codes hors ligne.
- **5 essais ratés bloquent le code** (le QR code aussi) : affiche-en un nouveau. Le PC met aussi l’adresse fautive en pause pendant une minute.

#### Corrigé

- Un téléphone qui tape un code de secours qui vient d’expirer est désormais prévenu qu’il a expiré (pendant 10 minutes), au lieu de « code introuvable ». Seul un téléphone qui connaît le code est prévenu ; les autres reçoivent la même réponse que s’il n’y avait aucun code.
- Dans l’appli du téléphone (téléchargement à part) : quand la réponse du PC à un appairage se perd en route et que l’appli essaie une autre adresse du PC, elle n’aboutit plus à « ce code a déjà servi ».
- Aucune autre correction de bug dans Atlas OS lui-même dans cette version.

#### Appli téléphone (préversion)

- L’appli téléphone d’Atlas OS (Android, **préversion**) est publiée à part, comme un téléchargement distinct. **Aujourd’hui elle sait seulement s’appairer à ton PC** (QR code ou code de secours) ; elle n’affiche pas encore ton planning. Le planning arrive avec une prochaine version de l’appli. Le code de secours demande Atlas OS 1.4.0 (le QR code marche dès la 1.3.0).

## 1.3.0 — 2026-12-09 — Smart planning, calendar export, padlock / Planification intelligente, export agenda, cadenas

### English

#### Before you update: make a backup

This version **changes the database** (a new migration, applied automatically the first time 1.3
opens your data). Before updating, open **Settings › My data › Export my data** and keep the `.atlasbackup` file.

- A backup made by 1.3 cannot be opened by 1.2.x (Atlas OS refuses backups from a newer version).
- If several PCs share the same data folder, update all of them to 1.3.

#### Smart planning

- **Calendar › Planning** spreads your open tasks over the coming days.
  - It follows the order you give your projects (main project, secondary, no. 3…, with ↑ / ↓).
  - It does not miss a deadline that can still be met: what is overdue or due that day comes first, then what cannot wait, then your project order.
  - It does not load a day beyond what you set (4 h a day, Monday to Friday by default; adjustable).
  - A task longer than what is left of a day continues the next day. What does not fit in the next 4 weeks is listed apart.
- The plan is never stored: it is recalculated as soon as you change a project's order, a priority or a due date.
- **The assistant answers "What should I do today?"** from the plan. This works without Ollama.
- Ollama stays local and remains the default. When it is installed, it now also sees the plan when you ask it a question.

#### Export to .ics

**Calendar › Planning › Download the calendar (.ics)** creates a standard calendar file that Google Calendar, Outlook, Apple Calendar and Thunderbird can open. It is made on your computer.

#### The padlock

Lock a project in **Calendar › Planning**. A locked project, its sub-projects, everything inside them and their links to other projects **never appear in an export or a sync**. They stay planned on your PC; in an export they only leave an unexplained gap. This rule is applied on Atlas OS's local server, from your data, whatever is asked.

#### Google Calendar and Microsoft calendar (optional, off by default)

- **Atlas OS stays 100 % local by default.** Nothing is sent anywhere unless you turn this on yourself.
- Turning it on shows a clear warning: your plan (without locked projects) is then sent to Google or Microsoft and stored there, in a separate "Atlas OS" calendar. It is one way only: your other calendars are not read.
- Atlas OS has no server and no shared account, so **you must create your own OAuth client ID** (about ten minutes). The steps are in [docs/PLANNING.md](https://github.com/TheLion007/atlas-os/blob/main/docs/PLANNING.md).
- **Honest note:** the Google and Microsoft connections were tested only against simulated servers, not against real Google or Microsoft accounts. Please report any problem.

#### Phone sync — preview

- **Only the PC side is here:**
  - **Settings › Phone** pairs a phone with a QR code (valid 5 minutes, one phone only), lists paired phones, removes one, and shows this PC's address.
  - A small local server answers only paired phones on your Wi-Fi. It listens only while a phone is paired or a QR code is shown.
  - Windows may ask once to allow Atlas OS on private networks.
  - The plan sent to a phone is encrypted, and never contains locked projects.
- **The Android app is not available yet.** It will come in a future version; until then there is nothing to pair with. No account will be needed.

**Full changelog:** [v1.2.1...v1.3.0](https://github.com/TheLion007/atlas-os/compare/v1.2.1...v1.3.0)

### Français

#### Avant de mettre à jour : fais une sauvegarde

Cette version **modifie la base de données** : une nouvelle migration s'applique automatiquement la première fois que la 1.3 ouvre tes données. Avant de mettre à jour, ouvre **Paramètres › Mes données › Exporter mes données** et garde le fichier `.atlasbackup`.

- Une sauvegarde faite par la 1.3 ne peut pas être ouverte par une 1.2.x : Atlas OS refuse les sauvegardes d'une version plus récente.
- Si plusieurs PC partagent le même dossier de données, mets-les tous à jour en 1.3.

#### Planification intelligente

- **Calendrier › Planning** répartit tes tâches ouvertes sur les jours à venir.
  - Il suit l'ordre que tu donnes à tes projets : projet principal, secondaire, n° 3…, avec ↑ / ↓.
  - Il ne rate pas une échéance encore tenable : d'abord ce qui est en retard ou à rendre ce jour-là, puis ce qui ne peut pas attendre, puis l'ordre de tes projets.
  - Il ne charge pas une journée au-delà de ce que tu as choisi : 4 h par jour, du lundi au vendredi par défaut, réglable.
  - Une tâche plus longue que ce qui reste d'une journée continue le lendemain. Ce qui ne rentre pas dans les 4 prochaines semaines est listé à part.
- Le planning n'est jamais stocké : il se recalcule dès que tu changes l'ordre d'un projet, une priorité ou une échéance.
- **L'assistant répond à « Qu'est-ce que je fais aujourd'hui ? »** à partir du planning. Cela marche sans Ollama.
- Ollama reste local et reste le mode par défaut. S'il est installé, il voit maintenant aussi le planning quand tu lui poses une question.

#### Export .ics

**Calendrier › Planning › Télécharger le calendrier (.ics)** crée un fichier d'agenda standard que Google Agenda, Outlook, Apple Calendrier et Thunderbird savent ouvrir. Il est fabriqué sur ton ordinateur.

#### Le cadenas

Verrouille un projet dans **Calendrier › Planning**. Un projet verrouillé, ses sous-projets, tout ce qu'ils contiennent et leurs liens vers d'autres projets **n'apparaissent jamais dans un export ni dans une synchro**. Ils restent planifiés sur ton PC ; dans un export, ils ne laissent qu'un créneau vide, sans explication. Cette règle est appliquée par le serveur local d'Atlas OS, à partir de tes données, quelle que soit la demande.

#### Google Agenda et agenda Microsoft (optionnel, désactivé par défaut)

- **Atlas OS reste 100 % local par défaut.** Rien n'est envoyé nulle part tant que tu ne l'actives pas toi-même.
- L'activation affiche un avertissement clair : ton planning (sans les projets verrouillés) est alors envoyé à Google ou à Microsoft et y reste stocké, dans un agenda séparé « Atlas OS ». C'est à sens unique : tes autres agendas ne sont pas lus.
- Atlas OS n'a ni serveur ni compte partagé : **chaque utilisateur doit créer son propre identifiant OAuth** (une dizaine de minutes). Les étapes sont dans [docs/PLANNING.md](https://github.com/TheLion007/atlas-os/blob/main/docs/PLANNING.md).
- **En toute honnêteté :** les connexions Google et Microsoft n'ont été testées que contre des serveurs simulés, pas avec de vrais comptes Google ou Microsoft. Signale-nous tout problème.

#### Synchro avec le téléphone — préversion

- **Seule la partie PC est là :**
  - **Paramètres › Téléphone** permet d'appairer un téléphone par QR code (valable 5 minutes, un seul téléphone), de voir et de retirer les téléphones appairés, et affiche l'adresse de ce PC.
  - Un petit serveur local ne répond qu'aux téléphones appairés, sur ton Wi-Fi. Il n'écoute que lorsqu'un téléphone est appairé ou qu'un QR code est affiché.
  - Windows peut demander une fois d'autoriser Atlas OS sur les réseaux privés.
  - Le planning envoyé au téléphone est chiffré et ne contient jamais les projets verrouillés.
- **L'appli Android n'est pas encore disponible.** Elle arrivera dans une prochaine version ; d'ici là, il n'y a rien à appairer. Aucun compte ne sera nécessaire.

**Liste complète des changements :** [v1.2.1...v1.3.0](https://github.com/TheLion007/atlas-os/compare/v1.2.1...v1.3.0)

## 1.2.1 — 2026-11-28 — Import keeps your level / L'import garde ton niveau

### English

- **Importing a backup with "Merge" now brings your assistant's level, your points, your outfits and your timer history along.** Before, only "Replace" did, and a merge left them at zero on the new device.
- Nothing earned is ever lost: the higher level wins, and the timer sessions of both devices are joined.

### Français

- **Importer une sauvegarde avec « Fusionner » ramène maintenant le niveau de ton assistant, tes points, ses tenues et l'historique du minuteur.** Avant, seul « Remplacer » le faisait, et une fusion les laissait à zéro sur le nouvel appareil.
- Rien de ce qui a été gagné n'est perdu : le niveau le plus haut l'emporte, et les sessions du minuteur des deux appareils sont réunies.

## 1.2.0 — 2026-11-19 — 3D assistants / Assistants en 3D

### English

- **Pip, Moka and Fil, your three assistants, are now 3D characters everywhere in the app.**
- They react to what is going on: they fall asleep when you are offline or inactive, wave when you arrive and when you come back, react to errors, and look like they are thinking while the assistant works.
- While the timer runs, they type on a laptop above the timer.
- Outfits unlock as you level up (beanie, glasses, party hat, bow, sunglasses, crown); you choose them in Settings.
- Project cards get a neon halo on hover, in the project's colour.

### Français

- **Pip, Moka et Fil, tes trois assistants, sont maintenant des personnages 3D partout dans l'app.**
- Ils réagissent à ce qui se passe : ils dorment quand tu es hors ligne ou inactif, font coucou à ton arrivée et à ton retour, réagissent aux erreurs, et prennent l'air de réfléchir quand l'assistant travaille.
- Quand le minuteur tourne, ils tapent sur un ordinateur portable au-dessus du minuteur.
- Des tenues se débloquent avec les niveaux (bonnet, lunettes, chapeau de fête, nœud, lunettes de soleil, couronne) ; tu les choisis dans Réglages.
- Les cartes de projet ont un halo néon au survol, dans la couleur du projet.

## 1.1.2 — 2026-11-11 — Contextual assistant / Assistant contextuel

### English

- **The assistant is now contextual: opened from a project, a sub-project or a task, it acts only inside that element.** A badge at the top of the panel shows the active context (for example "Roblox game › Map"), with a **Global mode** button to act on the whole application again. Opened anywhere else, it behaves as before.
- From a project it creates sub-projects or tasks; from a sub-project, tasks or sub-sub-projects; from a task, **sub-tasks**. It no longer creates duplicate projects and never goes looking elsewhere.
- It tells a sub-project (a set of tasks with its own goal, like "Map management") from a task (one precise action to tick, like "Draw the terrain"), and you can switch a proposed item from one to the other.
- Questions and quick answers (week, urgent, day) also stay inside the context.
- Tasks can now hold sub-tasks. Your data is migrated automatically; everything stays 100% local.

### Français

- **L'assistant est maintenant contextuel : ouvert depuis un projet, un sous-projet ou une tâche, il agit uniquement dans cet élément.** Un badge en haut du panneau indique le contexte actif (par exemple « Jeu Roblox › Map »), avec un bouton **Mode global** pour agir de nouveau sur toute l'application. Ouvert ailleurs, il se comporte comme avant.
- Depuis un projet, il crée des sous-projets ou des tâches ; depuis un sous-projet, des tâches ou des sous-sous-projets ; depuis une tâche, des **sous-tâches**. Il ne crée plus de projets en double et ne va jamais chercher ailleurs.
- Il distingue un sous-projet (un ensemble de tâches avec un objectif propre, comme « Gestion de la map ») d'une tâche (une action précise à cocher, comme « Dessiner le terrain »), et tu peux basculer un élément proposé de l'un à l'autre.
- Les questions et les réponses rapides (semaine, urgent, journée) restent aussi dans le contexte.
- Une tâche peut maintenant contenir des sous-tâches. Tes données sont migrées automatiquement ; tout reste 100 % local.

## 1.1.1 — 2026-11-09 — Sub-projects / Sous-projets

### English

- A sub-project now has the same interface as a project: the same header and the same tabs (Tasks, Notes, Vault, Timeline, Budget and risks, plus the Overview).
- A task attached to two containers (for example a project and its sub-project) is no longer counted twice in the project's progress.

### Français

- Un sous-projet a maintenant la même interface qu'un projet : le même en-tête et les mêmes onglets (Tâches, Notes, Coffre, Timeline, Budget et risques, plus l'Aperçu).
- Une tâche rattachée à deux conteneurs (par exemple un projet et son sous-projet) n'est plus comptée deux fois dans la progression du projet.

## 1.1.0 — 2026-11-09 — "My data" / « Mes données »

### English

- **Export and import.** One `.atlasbackup` file with everything (projects, work history, Vault documents and their files, timer, settings, mascot, preferences) and a `manifest.json` (version, date, device name, counts). Import checks the file, shows its content, and offers **Merge** (adds what is missing, the most recent wins) or **Replace** (explicit confirmation). A safety copy is always made first, and a failed import restores the previous state.
- **Data folder of your choice** (OneDrive, Google Drive, Dropbox, Syncthing…): move your data or use the data already there. A lock file warns "already open on [device]" with read-only, force or quit; it is refreshed every 30 s and considered stale after 2 minutes. Changes made by another device are detected.
- **Daily automatic backup** in a folder you choose, keeping the last 7.
- Clear French messages for a corrupted file, an unreachable folder or a version that is too recent. Everything stays 100% local.
- Known limits: cloud sync not tested with a real service; activity log and preferences are not merged; after a crash the lock stays up to 2 minutes.

### Français

- **Export et import.** Un seul fichier `.atlasbackup` avec tout (projets, historique de travail, documents du Coffre et leurs fichiers, minuteur, réglages, mascotte, préférences) et un `manifest.json` (version, date, nom de l'appareil, nombres). L'import vérifie le fichier, montre son contenu, et propose **Fusionner** (ajoute ce qui manque, le plus récent l'emporte) ou **Remplacer** (confirmation explicite). Une copie de sécurité est toujours faite avant, et un import raté remet l'état précédent.
- **Dossier de données au choix** (OneDrive, Google Drive, Dropbox, Syncthing…) : déplacer tes données ou utiliser celles déjà présentes. Un fichier verrou prévient « déjà ouvert sur [appareil] » avec lecture seule, forcer ou quitter ; il est rafraîchi toutes les 30 s et périmé après 2 minutes. Les changements faits par un autre appareil sont détectés.
- **Sauvegarde automatique quotidienne** dans un dossier de ton choix, en gardant les 7 dernières.
- Messages clairs en français pour un fichier corrompu, un dossier inaccessible ou une version trop récente. Tout reste 100 % local.
- Limites connues : synchro cloud non testée avec un vrai service ; journal d'activité et préférences non fusionnés ; après un plantage le verrou reste actif jusqu'à 2 minutes.

## 1.0.3

See / Voir `docs/release-notes/v1.0.3.md`.

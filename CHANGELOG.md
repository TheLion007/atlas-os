# Changelog

Versions are listed newest first. Each entry is in English, then in French.
Les versions sont listées de la plus récente à la plus ancienne. Chaque entrée est en anglais, puis en français.

## Unreleased — Smart planning / Planification intelligente

### English

- **Calendar › Planning: your open tasks spread over the coming days**, in the order you rank your projects (main, secondary…), without missing a deadline that can still be met and without loading a day beyond what you set (4 h by default, Monday to Friday).
- The plan is recalculated the moment you change a project's rank, a priority or a due date.
- **The assistant answers "What should I do today?"** from the plan, with or without Ollama; Ollama (still local, still the default) now also sees the plan.
- **Export to .ics**, readable by any calendar app.
- **Padlock on projects**: a locked project, its sub-projects and its links are never exported or synced.
- **Optional Google Calendar and Microsoft Outlook sync, off by default**, behind a clear warning that data then leaves the computer. See docs/PLANNING.md.

### Français

- **Calendrier › Planning : tes tâches ouvertes réparties sur les jours à venir**, dans l'ordre où tu classes tes projets (principal, secondaire…), sans rater une échéance encore tenable et sans charger une journée au-delà de ce que tu as choisi (4 h par défaut, du lundi au vendredi).
- Le planning se recalcule dès que tu changes l'ordre d'un projet, une priorité ou une échéance.
- **L'assistant répond à « Qu'est-ce que je fais aujourd'hui ? »** à partir du planning, avec ou sans Ollama ; Ollama (toujours local, toujours par défaut) voit maintenant aussi le planning.
- **Export .ics**, lisible par toutes les applis d'agenda.
- **Cadenas sur les projets** : un projet verrouillé, ses sous-projets et ses liens ne sont jamais exportés ni synchronisés.
- **Synchro optionnelle avec Google Agenda et l'agenda Microsoft, désactivée par défaut**, derrière un avertissement clair : des données quittent alors l'ordinateur. Voir docs/PLANNING.md.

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

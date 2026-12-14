import { area } from "./define";

/**
 * Smart planning: the "Planning" view of the Calendar, the project order and padlocks, the ICS
 * export and the optional external calendars (off by default, behind a clear warning).
 */
export const plan = area(
  {
    "plan.title": "Planning",
    "plan.tab": "Planning",
    "plan.summary":
      "{count} block planned over {days} days | {count} blocks planned over {days} days",
    "plan.lateCount":
      "{count} task will miss its deadline | {count} tasks will miss their deadline",
    "plan.unscheduledCount": "{count} task does not fit yet | {count} tasks do not fit yet",
    "plan.empty": "Nothing to plan: no open task. Add tasks to your projects and they appear here.",
    "plan.dayOff": "Day off",
    "plan.free": "Nothing planned: free time.",
    "plan.load": "{used} / {capacity}",
    "plan.part": "(part {part})",
    "plan.inbox": "No project",
    "plan.dueOn": "due {date}",
    "plan.late": "Late",
    "plan.reason.overdue": "Overdue",
    "plan.reason.due": "Due that day",
    "plan.reason.deadline": "Deadline",
    "plan.reason.priority": "Priority",
    "plan.intensity.light": "light",
    "plan.intensity.heavy": "heavy",
    "plan.extraHeavy.overdue": "Over the heavy-task limit: it is overdue",
    "plan.extraHeavy.deadline": "Over the heavy-task limit: its deadline comes first",
    "plan.heavyPerDay": "Heavy tasks per day",
    "plan.heavyNoLimit": "No limit",
    "plan.unscheduled": "Does not fit yet",
    "plan.unscheduledHint":
      "These tasks do not fit in the coming weeks with the daily load you set. Raise the load, add working days or move a deadline.",
    "plan.lockedHint": "Locked: planned here, never exported or synced",
    "plan.lockHint": "Lock: this project, its sub-projects and its links never leave this computer",
    "plan.order": "Project order",
    "plan.orderHint": "The planner serves the first project first, unless a deadline cannot wait.",
    "plan.noProject": "No open project yet.",
    "plan.rank.main": "Main project",
    "plan.rank.secondary": "Secondary",
    "plan.rank.nth": "No. {n}",
    "plan.up": "Move “{title}” up",
    "plan.down": "Move “{title}” down",
    "plan.lock": "Lock “{title}”",
    "plan.unlock": "Unlock “{title}”",
    "plan.lockedToast": "“{title}” is locked: it will never be exported or synced",
    "plan.unlockedToast": "“{title}” is unlocked",
    "plan.replanned": "Order saved, plan recalculated",
    "plan.settings": "Your days",
    "plan.dailyLoad": "Work per day",
    "plan.dayStart": "Day starts at",
    "plan.workDays": "Working days",
    "plan.export": "Export",
    "plan.exportHint":
      "An .ics file any calendar app can open (Google, Outlook, Apple, Thunderbird…). Made on this computer; locked projects are never in it.",
    "plan.exportIcs": "Download the calendar (.ics)",
    "plan.exported": "Calendar exported",
    "plan.ask.today": "Today's plan ({time}):",
    "plan.ask.next": "Nothing planned today. Next: {date} ({time}):",
    "plan.ask.late":
      "Careful: {count} task will miss its deadline. | Careful: {count} tasks will miss their deadline.",
    "plan.ask.see": "The whole plan is in Calendar › Planning.",
    "plan.ics.calendar": "Atlas OS",
    "plan.ics.deadline": "Deadline",
    "plan.ics.project": "Project",
    "plan.ics.due": "Due",
    "plan.ics.part": "Part",
    "plan.sync.title": "External calendars (optional)",
    "plan.sync.intro":
      "Off by default. Atlas OS works 100 % on this computer; turning one on sends your plan to that provider.",
    "plan.sync.google": "Google Calendar",
    "plan.sync.microsoft": "Microsoft Outlook",
    "plan.sync.off": "Off",
    "plan.sync.on": "Connected",
    "plan.sync.waiting": "Waiting for sign-in…",
    "plan.sync.enable": "Turn on…",
    "plan.sync.retry": "Sign in again…",
    "plan.sync.now": "Sync now",
    "plan.sync.syncing": "Syncing…",
    "plan.sync.disconnect": "Disconnect",
    "plan.sync.last": "Last sync: {when}",
    "plan.sync.never": "Never synced yet.",
    "plan.sync.done": "{count} event sent to {where} | {count} events sent to {where}",
    "plan.sync.stopped": "{where} disconnected; its access is forgotten",
    "plan.sync.opened": "Finish signing in to {where} in your browser",
    "plan.sync.warnTitle": "Connect {where}?",
    "plan.sync.warnLeave":
      "Data will leave this computer: your plan is sent to {where}'s servers and stored there.",
    "plan.sync.warnWhat":
      "What is sent: the titles of your planned tasks, the names of their projects, their times and deadlines, into a separate “Atlas OS” calendar.",
    "plan.sync.warnLocked": "Locked projects, their sub-projects and their links are never sent.",
    "plan.sync.warnOneWay":
      "One way only: nothing is read back from your other calendars, and Atlas OS keeps working without it.",
    "plan.sync.warnStop":
      "You can disconnect at any time; the events already sent stay at the provider until you delete that calendar.",
    "plan.sync.setup.google":
      "You need your own OAuth client (type “Desktop app”) from the Google Cloud console, with the Google Calendar API enabled. The steps are in docs/PLANNING.md.",
    "plan.sync.setup.microsoft":
      "You need your own app registration in Microsoft Entra (platform “Mobile and desktop”, redirect http://127.0.0.1). The steps are in docs/PLANNING.md.",
    "plan.sync.clientId": "Client ID",
    "plan.sync.clientSecret": "Client secret (Google “Desktop app” clients have one)",
    "plan.sync.agree":
      "I understand that my plan (without locked projects) will be sent to {where}.",
    "plan.sync.connect": "Sign in to {where}",
    "plan.sync.callbackOk": "Atlas OS is connected. You can close this tab and go back to the app.",
    "plan.sync.callbackFailed": "The connection did not work. Go back to Atlas OS and try again.",
  },
  {
    "plan.title": "Planning",
    "plan.tab": "Planning",
    "plan.summary":
      "{count} bloc planifié sur {days} jours | {count} blocs planifiés sur {days} jours",
    "plan.lateCount":
      "{count} tâche ne tiendra pas son échéance | {count} tâches ne tiendront pas leur échéance",
    "plan.unscheduledCount":
      "{count} tâche ne rentre pas encore | {count} tâches ne rentrent pas encore",
    "plan.empty":
      "Rien à planifier : aucune tâche ouverte. Ajoute des tâches à tes projets, elles apparaîtront ici.",
    "plan.dayOff": "Repos",
    "plan.free": "Rien de planifié : temps libre.",
    "plan.load": "{used} / {capacity}",
    "plan.part": "(partie {part})",
    "plan.inbox": "Sans projet",
    "plan.dueOn": "pour le {date}",
    "plan.late": "En retard",
    "plan.reason.overdue": "En retard",
    "plan.reason.due": "À rendre ce jour",
    "plan.reason.deadline": "Échéance",
    "plan.reason.priority": "Priorité",
    "plan.intensity.light": "léger",
    "plan.intensity.heavy": "lourd",
    "plan.extraHeavy.overdue": "Lourde en plus de la limite : elle est en retard",
    "plan.extraHeavy.deadline": "Lourde en plus de la limite : son échéance passe avant",
    "plan.heavyPerDay": "Tâches lourdes par jour",
    "plan.heavyNoLimit": "Sans limite",
    "plan.unscheduled": "Ne rentre pas encore",
    "plan.unscheduledHint":
      "Ces tâches ne tiennent pas dans les semaines à venir avec la charge choisie. Augmente la charge, ajoute des jours travaillés ou décale une échéance.",
    "plan.lockedHint": "Verrouillé : planifié ici, jamais exporté ni synchronisé",
    "plan.lockHint":
      "Verrouiller : ce projet, ses sous-projets et ses liens ne quittent jamais cet ordinateur",
    "plan.order": "Ordre des projets",
    "plan.orderHint":
      "Le planning sert d’abord le premier projet, sauf si une échéance ne peut pas attendre.",
    "plan.noProject": "Aucun projet ouvert pour l’instant.",
    "plan.rank.main": "Projet principal",
    "plan.rank.secondary": "Secondaire",
    "plan.rank.nth": "N° {n}",
    "plan.up": "Monter « {title} »",
    "plan.down": "Descendre « {title} »",
    "plan.lock": "Verrouiller « {title} »",
    "plan.unlock": "Déverrouiller « {title} »",
    "plan.lockedToast": "« {title} » est verrouillé : il ne sera jamais exporté ni synchronisé",
    "plan.unlockedToast": "« {title} » est déverrouillé",
    "plan.replanned": "Ordre enregistré, planning recalculé",
    "plan.settings": "Tes journées",
    "plan.dailyLoad": "Travail par jour",
    "plan.dayStart": "Début de journée",
    "plan.workDays": "Jours travaillés",
    "plan.export": "Exporter",
    "plan.exportHint":
      "Un fichier .ics que toute appli d’agenda sait ouvrir (Google, Outlook, Apple, Thunderbird…). Fabriqué sur cet ordinateur ; les projets verrouillés n’y sont jamais.",
    "plan.exportIcs": "Télécharger le calendrier (.ics)",
    "plan.exported": "Calendrier exporté",
    "plan.ask.today": "Ton plan du jour ({time}) :",
    "plan.ask.next": "Rien de planifié aujourd’hui. Prochain jour : {date} ({time}) :",
    "plan.ask.late":
      "Attention : {count} tâche ne tiendra pas son échéance. | Attention : {count} tâches ne tiendront pas leur échéance.",
    "plan.ask.see": "Le planning complet est dans Calendrier › Planning.",
    "plan.ics.calendar": "Atlas OS",
    "plan.ics.deadline": "Échéance",
    "plan.ics.project": "Projet",
    "plan.ics.due": "Pour le",
    "plan.ics.part": "Partie",
    "plan.sync.title": "Agendas externes (optionnel)",
    "plan.sync.intro":
      "Désactivé par défaut. Atlas OS fonctionne à 100 % sur cet ordinateur ; en activer un envoie ton planning à ce fournisseur.",
    "plan.sync.google": "Google Agenda",
    "plan.sync.microsoft": "Agenda Microsoft (Outlook)",
    "plan.sync.off": "Désactivé",
    "plan.sync.on": "Connecté",
    "plan.sync.waiting": "En attente de connexion…",
    "plan.sync.enable": "Activer…",
    "plan.sync.retry": "Se reconnecter…",
    "plan.sync.now": "Synchroniser maintenant",
    "plan.sync.syncing": "Synchronisation…",
    "plan.sync.disconnect": "Déconnecter",
    "plan.sync.last": "Dernière synchro : {when}",
    "plan.sync.never": "Jamais synchronisé pour l’instant.",
    "plan.sync.done":
      "{count} événement envoyé vers {where} | {count} événements envoyés vers {where}",
    "plan.sync.stopped": "{where} déconnecté ; son accès est oublié",
    "plan.sync.opened": "Termine la connexion à {where} dans ton navigateur",
    "plan.sync.warnTitle": "Connecter {where} ?",
    "plan.sync.warnLeave":
      "Des données vont quitter cet ordinateur : ton planning est envoyé sur les serveurs de {where} et y reste stocké.",
    "plan.sync.warnWhat":
      "Ce qui est envoyé : le titre des tâches planifiées, le nom de leurs projets, leurs horaires et leurs échéances, dans un agenda séparé « Atlas OS ».",
    "plan.sync.warnLocked":
      "Les projets verrouillés, leurs sous-projets et leurs liens ne sont jamais envoyés.",
    "plan.sync.warnOneWay":
      "Sens unique : rien n’est relu dans tes autres agendas, et Atlas OS continue de marcher sans.",
    "plan.sync.warnStop":
      "Tu peux te déconnecter à tout moment ; les événements déjà envoyés restent chez le fournisseur tant que tu ne supprimes pas cet agenda.",
    "plan.sync.setup.google":
      "Il te faut ton propre client OAuth (type « Application de bureau ») créé dans la console Google Cloud, avec l’API Google Calendar activée. Les étapes sont dans docs/PLANNING.md.",
    "plan.sync.setup.microsoft":
      "Il te faut ta propre inscription d’application dans Microsoft Entra (plateforme « Applications mobiles et de bureau », redirection http://127.0.0.1). Les étapes sont dans docs/PLANNING.md.",
    "plan.sync.clientId": "ID client",
    "plan.sync.clientSecret":
      "Code secret du client (les clients Google « Application de bureau » en ont un)",
    "plan.sync.agree":
      "J’ai compris que mon planning (sans les projets verrouillés) sera envoyé à {where}.",
    "plan.sync.connect": "Se connecter à {where}",
    "plan.sync.callbackOk":
      "Atlas OS est connecté. Tu peux fermer cet onglet et revenir dans l’application.",
    "plan.sync.callbackFailed": "La connexion n’a pas abouti. Reviens dans Atlas OS et réessaie.",
  },
);

import { area } from "./define";

/** Settings › Phone: pairing a phone with a QR code, the paired phones, revoking one. */
export const phone = area(
  {
    "st.nav.phone": "Phone",
    "phone.title": "Phone",
    "phone.sub":
      "Take your plan on your phone, without an account: the phone copies it over your home Wi-Fi.",
    "phone.how": "Pair a phone once by scanning a QR code with the Atlas OS phone app.",
    "phone.pair": "Pair a phone",
    "phone.scan": "Scan this code with the Atlas OS phone app",
    "phone.scanHint": "Phone and PC must be on the same Wi-Fi. The code works for one phone only.",
    "phone.left": "Valid for {time} more",
    "phone.secret": "This code holds a secret key: do not share it, not even as a screenshot.",
    "phone.codeLabel": "Backup code",
    "phone.codeHint":
      "No camera? In the phone app choose “Enter the code by hand”, then type this code and this PC's address (below). 5 wrong tries block the code.",
    "phone.regenerate": "New code",
    "phone.noNetwork":
      "This PC is not on a local network: a phone will not be able to reach it. Connect to your Wi-Fi.",
    "phone.qrLabel": "Pairing QR code",
    "phone.cancel": "Cancel",
    "phone.expired": "The code expired before a phone scanned it.",
    "phone.newCode": "Show a new code",
    "phone.address": "This PC's address",
    "phone.addressHint":
      "Where your phone reaches this PC on your Wi-Fi. Useful if it no longer finds it (new Wi-Fi, new address).",
    "phone.standby": "Stay available when the window is closed",
    "phone.standbySub":
      "Closing the window keeps a small icon near the clock so your phone can still sync. The plan is updated when you open Atlas OS again.",
    "phone.list": "Paired phones",
    "phone.none": "No phone paired yet.",
    "phone.pairedOn": "Paired {when}",
    "phone.seen": "last seen {when}",
    "phone.paired": "“{name}” is paired",
    "phone.revoke": "Remove",
    "phone.revokeOne": "Remove “{name}”",
    "phone.revokeTitle": "Remove “{name}”?",
    "phone.revokeBody":
      "This phone will no longer receive your plan. What it already copied stays on it until you remove the app or pair it again.",
    "phone.revoked": "“{name}” removed",
  },
  {
    "st.nav.phone": "Téléphone",
    "phone.title": "Téléphone",
    "phone.sub":
      "Emporte ton planning sur ton téléphone, sans compte : il le copie par le Wi-Fi de la maison.",
    "phone.how":
      "Appaire un téléphone une seule fois en scannant un QR code avec l’appli Atlas OS.",
    "phone.pair": "Appairer un téléphone",
    "phone.scan": "Scanne ce code avec l’appli Atlas OS du téléphone",
    "phone.scanHint":
      "Le téléphone et le PC doivent être sur le même Wi-Fi. Le code ne marche que pour un téléphone.",
    "phone.left": "Valable encore {time}",
    "phone.secret":
      "Ce code contient une clé secrète : ne le partage pas, pas même en capture d’écran.",
    "phone.codeLabel": "Code de secours",
    "phone.codeHint":
      "Pas d’appareil photo ? Dans l’appli du téléphone, choisis « Saisir le code à la main », puis tape ce code et l’adresse de ce PC (plus bas). 5 essais ratés bloquent le code.",
    "phone.regenerate": "Nouveau code",
    "phone.noNetwork":
      "Ce PC n’est relié à aucun réseau local : le téléphone ne pourra pas le joindre. Connecte-toi à ton Wi-Fi.",
    "phone.qrLabel": "QR code d’appairage",
    "phone.cancel": "Annuler",
    "phone.expired": "Le code a expiré avant qu’un téléphone le scanne.",
    "phone.newCode": "Afficher un nouveau code",
    "phone.address": "Adresse de ce PC",
    "phone.addressHint":
      "Là où ton téléphone joint ce PC sur ton Wi-Fi. Utile s’il ne le retrouve plus (nouveau Wi-Fi, nouvelle adresse).",
    "phone.standby": "Rester disponible quand la fenêtre est fermée",
    "phone.standbySub":
      "Fermer la fenêtre laisse une petite icône près de l’horloge : ton téléphone peut encore se synchroniser. Le planning est mis à jour quand tu rouvres Atlas OS.",
    "phone.list": "Téléphones appairés",
    "phone.none": "Aucun téléphone appairé pour l’instant.",
    "phone.pairedOn": "Appairé le {when}",
    "phone.seen": "vu le {when}",
    "phone.paired": "« {name} » est appairé",
    "phone.revoke": "Retirer",
    "phone.revokeOne": "Retirer « {name} »",
    "phone.revokeTitle": "Retirer « {name} » ?",
    "phone.revokeBody":
      "Ce téléphone ne recevra plus ton planning. Ce qu’il a déjà copié y reste tant que tu ne supprimes pas l’appli ou ne l’appaires pas de nouveau.",
    "phone.revoked": "« {name} » retiré",
  },
);

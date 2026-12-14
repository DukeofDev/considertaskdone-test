# ConsiderTaskDone

[English](#english) · [Français](#français)

## English

A to-do and appointment list for your phone. Your tasks stay in **your own** Google Sheet. Share the sheet with someone and they get the same list.

The app is available in English and French. It follows your phone's language; you can change it on the welcome screen or in ⚙️.

- **App:** https://app.considertaskdone.com/
- **Demo, nothing to set up:** https://app.considertaskdone.com/?demo (made-up data, nothing is saved)
- **Privacy policy:** https://app.considertaskdone.com/privacy.html

### Getting started

Use Chrome or Samsung Internet. There is nothing to install and no Google project to create.

1. Open the app, tap **Sign in with Google** and pick your account. If Google shows a checkbox for Drive file access, tick it.
2. Pick a board:
   - **Create my board** creates a ready-to-use sheet called "ConsiderTaskDone" in your Google Drive.
   - **Choose a sheet** opens a sheet you already have, or one that was shared with you.
3. Tap **+**, then the 🎤 microphone, and say what needs doing. Check the result and tap **Add**. Nothing is saved before that.

Tip: in Chrome's ⋮ menu, "Add to Home screen" creates an icon.

### Gestures

| On… | Gesture | Result |
| --- | --- | --- |
| Your task | Swipe left, or check it | Done 🎉 |
| Your task | Swipe right | Postponed to tomorrow |
| An unassigned task | Swipe left | You take it |
| An unassigned task | Swipe right | Deleted |
| Any task | Long press | All details, and editing |
| The page | Pull down, or ↻ | Refresh |

You have 5 seconds to undo a gesture. A deleted task stays in the sheet, marked as cancelled. Settings (⚙️) holds the colours and light or dark mode.

### Members and recurring tasks

- Home → **👥 Members**: add, rename or remove the people you can assign tasks to. Everyone sharing the sheet sees the same list. Add someone's Google email to share the sheet with them at the same time.
- A recurring task (daily, weekly, every 2 weeks, monthly, yearly) comes back when you check it off, or when its due date has passed. It needs a date.
- There is no server, so the next occurrence is created when someone opens or refreshes the app.

### Sharing and privacy

- Share from Home → **👥 Members** with the person's Google email, then tap **Send the invitation** and send the link by text or Messenger. They tap it, sign in with that account and confirm the board once in Google's window (in the browser or in the Android app). Google's own email is only a backup.
- You can also share the sheet from Google Sheets (find it in your Google Drive); they then use **Choose a sheet** → **Shared with me**. Removing someone's access is done there too.
- Access is exactly what Google sharing allows. Anyone with access to the sheet sees every task in it.
- The app only reaches the files it creates or that you pick (`drive.file`), not the rest of your Drive.
- There is no server: your phone talks directly to Google.
- Dictated sentences are analysed on your device (date, time, priority, repeat, reminder, people, category by keywords); they are not sent to any analysis service. Speech recognition itself is done by your browser or phone.

### Offline and reminders

- The app keeps a copy on your device: it opens without a network and sends your changes when the connection returns.
- Optional: ⚙️ → **Calendar reminders** copies your dated tasks to a separate "ConsiderTaskDone" calendar in Google Calendar, so your phone can remind you. It asks for calendar permissions only when you turn it on.

### Current limits

- The web page itself sends no notifications; use calendar reminders.
- The Google sign-in lasts about an hour. Then tap **Sign in again**; changes made meanwhile are kept and sent.
- The Android version, with its own reminders, is still being tested and is not on the Play Store yet.

### Development

A static page with no build step, published with GitHub Pages.

```sh
npm test            # logic (Node 20+)
python3 e2e/run.py  # browser, with a fake Google (Playwright)
```

To run your own copy, create a Google Cloud project with the Sheets, Drive and Picker APIs, a web OAuth client for your address, and an API key restricted to the Picker (allowed sites: your address and `https://docs.google.com/*`). Put the client ID, key and project number in [`js/config.js`](js/config.js). These values are public by design. **Never put a secret key there.**

Android invitation links are App Links: [`.well-known/assetlinks.json`](.well-known/assetlinks.json) must list the SHA-256 fingerprint of every certificate that signs the app (the CI debug key today, the Play app signing key later). Without it, links open in the browser.

The sheet has a `Tâches` tab (21 columns, task IDs like `T-001` never reused, dates as `YYYY-MM-DD HH:MM` text) and a `Schéma` tab that feeds the drop-down lists. Columns V and W hold signatures and column X links recurring tasks, only if those columns are free.

---

## Français

Une liste de tâches et de rendez-vous pour le téléphone. Tes tâches restent dans **ta** feuille Google Sheets. Tu partages la feuille avec quelqu'un, et cette personne a la même liste.

- **Application :** https://app.considertaskdone.com/
- **Démo, sans rien installer :** https://app.considertaskdone.com/?demo (données inventées, rien n'est enregistré)
- **Politique de confidentialité :** https://app.considertaskdone.com/privacy.html

### Pour commencer

Utilise Chrome ou Samsung Internet. Il n'y a rien à installer et aucun projet Google à créer.

1. Ouvre l'application, touche **Se connecter avec Google** et choisis ton compte. Si Google montre une case pour l'accès aux fichiers Drive, coche-la.
2. Choisis un tableau :
   - **Créer mon tableau** crée dans ton Google Drive une feuille « ConsiderTaskDone » prête à utiliser.
   - **Choisir une feuille** ouvre une feuille que tu as déjà, ou qu'on t'a partagée.
3. Touche **+**, puis le micro 🎤, et dis ce qu'il faut faire. Vérifie le résultat et touche **Ajouter**. Rien n'est enregistré avant.

L'application est offerte en français et en anglais. Elle suit la langue de ton téléphone ; tu peux la changer à l'accueil ou dans ⚙️.

Astuce : dans le menu ⋮ de Chrome, « Ajouter à l'écran d'accueil » crée une icône.

### Les gestes

| Sur… | Geste | Résultat |
| --- | --- | --- |
| Ta tâche | Glisser à gauche, ou cocher | Fait 🎉 |
| Ta tâche | Glisser à droite | Reportée à demain |
| Une tâche non assignée | Glisser à gauche | Je m'en occupe |
| Une tâche non assignée | Glisser à droite | Supprimée |
| N'importe quelle tâche | Appui long | Tous les détails, et modification |
| La page | Tirer vers le bas, ou ↻ | Actualiser |

Tu as 5 secondes pour annuler un geste. Une tâche supprimée reste dans la feuille avec le statut « Annulé ». Les réglages (⚙️) contiennent les couleurs et le mode clair ou sombre.

### Membres et tâches qui reviennent

- Accueil → **👥 Membres** : ajoute, renomme ou retire les personnes à qui assigner des tâches. Tous ceux qui partagent la feuille voient la même liste. Ajoute le courriel Google d'une personne pour lui partager la feuille en même temps.
- Une tâche récurrente (quotidienne, hebdomadaire, aux 2 semaines, mensuelle, annuelle) revient quand tu la coches, ou quand son échéance est passée. Il lui faut une date.
- Il n'y a pas de serveur : la suivante se crée quand quelqu'un ouvre ou actualise l'application.

### Partage et vie privée

- Partage depuis Accueil → **👥 Membres** avec le courriel Google de la personne, puis touche **Envoyer l'invitation** et envoie le lien par texto ou Messenger. Elle le touche, se connecte avec ce compte et confirme le tableau une seule fois dans la fenêtre de Google (dans le navigateur ou dans l'appli Android). Le courriel de Google ne sert que de secours.
- Tu peux aussi partager la feuille depuis Google Sheets (elle est dans ton Google Drive) ; la personne utilise alors **Choisir une feuille** → **Partagées avec moi**. C'est là aussi qu'on retire un accès.
- L'accès est exactement celui du partage Google. Toute personne qui a accès à la feuille voit toutes ses tâches.
- L'application n'atteint que les fichiers qu'elle crée ou que tu choisis (`drive.file`), pas le reste de ton Drive.
- Il n'y a pas de serveur : ton téléphone parle directement à Google.
- Les phrases dictées sont analysées sur ton appareil (date, heure, priorité, récurrence, rappel, personnes, catégorie par mots-clés) ; elles ne sont envoyées à aucun service d'analyse. La reconnaissance de la voix, elle, est faite par ton navigateur ou ton téléphone.

### Sans réseau et rappels

- L'application garde une copie sur ton appareil : elle s'ouvre sans réseau et envoie tes changements au retour de la connexion.
- Facultatif : ⚙️ → **Rappels par l'agenda** copie tes tâches datées dans un agenda « ConsiderTaskDone » à part, dans Google Agenda, pour que ton téléphone te les rappelle. L'autorisation d'agenda n'est demandée que si tu l'actives.

### Limites actuelles

- La page web n'envoie pas de notification elle-même ; utilise les rappels par l'agenda.
- La connexion Google dure environ une heure. Touche alors **Reconnecter** ; les changements faits entre-temps sont gardés et envoyés.
- La version Android, avec ses propres rappels, est encore en essai et n'est pas sur le Play Store.

### Développement

Page statique, sans étape de construction, publiée par GitHub Pages.

```sh
npm test            # logique (Node 20+)
python3 e2e/run.py  # navigateur, avec un Google simulé (Playwright)
```

Pour héberger ta propre copie, crée un projet Google Cloud avec les API Sheets, Drive et Picker, un client OAuth Web pour ton adresse et une clé API limitée au Picker (sites permis : ton adresse et `https://docs.google.com/*`). Mets l'ID client, la clé et le numéro de projet dans [`js/config.js`](js/config.js). Ces valeurs sont faites pour être visibles. **N'y mets jamais de clé secrète.**

Les liens d'invitation ouvrent l'appli Android grâce aux App Links : [`.well-known/assetlinks.json`](.well-known/assetlinks.json) doit contenir l'empreinte SHA-256 de chaque certificat qui signe l'appli (la clé de débogage de la CI aujourd'hui, la clé de signature Play plus tard). Sans elle, les liens s'ouvrent dans le navigateur.

La feuille a un onglet `Tâches` (21 colonnes, IDs comme `T-001` jamais réutilisés, dates en texte `AAAA-MM-JJ HH:MM`) et un onglet `Schéma` qui alimente les listes. Les colonnes V et W servent aux signatures et X à la récurrence, seulement si elles sont libres.

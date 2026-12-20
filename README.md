# Habit & cleaning sheets

Keep your habit and cleaning tasks in one list, share it between two people, and print it as A4 sheets with
9 mm circles for 8 mm stickers.

![Editing the tasks of a page](docs/editor.jpg)

- **Pages**: daily, weekly, monthly and seasonal, each with its own bands of tasks. A page that gets too full goes on to
  another; a band is never split, and circles never shrink.
- **Tasks**: a small note, one to three circles, and the days they are on. Other days get a crossed-out circle; so do
  workday tasks on weekends and on the bank holidays of your country.
- **Printing**: pick a month. Daily sheets hold days 1–16 on the front and 17–end on the back; weekly sheets 15 weeks,
  monthly and seasonal ones a year, counted from the start date in Setup. Print at 100% / Actual size.
  **Save as PDF** next to a set gives that set on its own, named after it (e.g. “Daily – December 2026”).

![The sheets for a month](docs/print.jpg)

## Use it
Open https://sticker-tracker-37429.web.app, or run it yourself with Python 3:

```bash
npm start
```

That one is at http://localhost:8123. Try the example, or import a [task file](example-tasks.txt), which also explains
how pages, bands and print sets are written.

## Your data
The list is kept in your browser. Sign in with Google in **Setup** to have the same list on every device: it is locked
with your shared password before it leaves the device, and stored in a Firebase Realtime Database. Without the password
nobody can read it, and it can't be recovered or changed later. A device only writes over the version it last saw, so when both of you
changed the list at once, you choose which to keep. Save a copy of the task file now and then in **Setup**.

Bank holidays are looked up at [date.nager.at](https://date.nager.at), which only gets the country and the year.

It lives on a site of its own (`sticker-tracker-37429.web.app`): every page on the same site can read what the browser
keeps for it, so nothing else is published there. Always use that address: the same app on another one starts empty.

To sync your own copy, put your Firebase project in `demo/js/firebase.js` and in the security policy of both
`index.html` files, turn on Google sign-in, add your site to the authorised domains, and use
[`firebase/database.rules.json`](firebase/database.rules.json) as the database rules, with your two emails in place of
the examples.

## Change it
Plain HTML, CSS and JavaScript, no build step. `npm test` runs the checks (Node 20 or newer).
`npm install`, then `npm run test:rules` checks the database rules and both apps' syncing in the Firebase emulator
(needs Java 21).

| Where | What |
|---|---|
| `paper/app.js` | Screens |
| `paper/tasks.js` | Reading and writing the task file, pages and print sets |
| `paper/sheets.js` | Printed sheets |
| `paper/sync.js` | Sharing the list (uses `demo/js/crypto.js` and `demo/js/firebase.js`) |
| `firebase/` | Database rules and their checks |
| `firebase.json`, `.github/workflows/deploy.yml` | Putting the app online |

## Put it online
Every push to `main` runs the checks and puts the app on Firebase Hosting (free plan). `npm run site` picks what goes
online, from committed files only: a new file or folder outside `paper/` and `demo/` has to be added there. Browsers
check for a new version of every file each time the app opens, so old and new ones don't get mixed.

The database rules never go along: paste them into the Firebase console by hand, with the real emails.

GitHub signs in to Google [without a stored key](https://github.com/google-github-actions/auth#indirect-wif), with an
account that can only change Hosting. For your own copy, set that up in your project and change the names in
`firebase.json` and `deploy.yml`.

## Sticker tracker (demo)
The earlier app, at [/demo/](https://sticker-tracker-37429.web.app/demo/). Put stickers on your household and habit tasks, see how you are doing, and print the same sheets on A4.

![The app in a wide window](docs/desktop.png)

On a phone:

| Stick | Tasks | Stickers | Stats |
|---|---|---|---|
| ![Today's tasks with stickers](docs/stick.png) | ![Editing the task list](docs/tasks.png) | ![Choosing a sticker](docs/stickers.png) | ![Stickers per person](docs/stats.png) |

- **Shared tasks** are compared between two people. **Personal tasks** only show to their owner, and are measured against the plan.
- **Workday tasks** are crossed out on weekends, days off and the bank holidays of your country.
- **Printing** gives A4 landscape sheets in the same pixel look, with 9 mm circles for 8 mm stickers.

![A printed sheet](docs/sheet.png)

| Where | What |
|---|---|
| `demo/js/app.js`, `demo/js/editor.js` | Screens |
| `demo/js/components.js` | Shared building blocks |
| `demo/js/store.js`, `demo/js/tasks.js` | Saving, counting, the task list |
| `demo/js/sync.js`, `demo/js/crypto.js`, `demo/js/firebase.js` | Syncing, locking, Google sign-in |
| `demo/js/dates.js`, `demo/js/holidays.js` | Days, weeks, seasons, days off |
| `demo/js/paper.js` | Printed sheets |
| `demo/tools/` | Draws the pixel font, stickers and icons |

## Licences
| What | Licence |
|---|---|
| Code, pixel font, stickers | [MIT](LICENSE) |
| Icons, mostly from [Tabler Icons](https://tabler.io/icons) | [MIT](licenses/Tabler-Icons-MIT.txt) |
| [Inter](https://rsms.me/inter/) font, for letters the pixel font lacks | [SIL Open Font License](licenses/Inter-OFL.txt) |

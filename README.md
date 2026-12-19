# Sticker tracker

Put stickers on your household and habit tasks, see how you are doing, and print the same sheets on A4.

![The app in a wide window](docs/desktop.png)

On a phone:

| Stick | Tasks | Stickers | Stats |
|---|---|---|---|
| ![Today's tasks with stickers](docs/stick.png) | ![Editing the task list](docs/tasks.png) | ![Choosing a sticker](docs/stickers.png) | ![Stickers per person](docs/stats.png) |

- **Shared tasks** are compared between two people. **Personal tasks** only show to their owner, and are measured against the plan.
- **Workday tasks** are crossed out on weekends, days off and the bank holidays of your country.
- **Printing** gives A4 landscape sheets in the same pixel look, with 9 mm circles for 8 mm stickers.

![A printed sheet](docs/sheet.png)

## Use it
Open https://xxvazquez.github.io/task_management/, or run it yourself with Python 3:

```bash
npm start
```

That one is at http://localhost:8123. Start empty, try the example or import a [task file](example-tasks.txt).

## Your data
Tasks and stickers are kept in your browser. Save a backup now and then in **Setup**.

Sign in with Google to have the same tasks, stickers and stats on every device. They are locked with your shared password
before they leave the device, and stored in a Firebase Realtime Database. Without the password nobody can read them, and
it can't be recovered. Changes made offline are sent later.

Bank holidays are looked up at [date.nager.at](https://date.nager.at), which only gets the country and the year.

To sync your own copy, put your Firebase project in `js/firebase.js` and in the security policy in `index.html`, turn on
Google sign-in, and only allow your accounts to read and write `spaces/home` in the database rules.

## Change it
Plain HTML, CSS and JavaScript, no build step. `npm test` runs the checks (Node 20 or newer).

| Where | What |
|---|---|
| `js/app.js`, `js/editor.js` | Screens |
| `js/components.js` | Shared building blocks |
| `js/store.js`, `js/tasks.js` | Saving, counting, the task list |
| `js/sync.js`, `js/crypto.js`, `js/firebase.js` | Syncing, locking, Google sign-in |
| `js/dates.js`, `js/holidays.js` | Days, weeks, seasons, days off |
| `js/paper.js` | Printed sheets |
| `tools/` | Draws the pixel font, stickers and icons |

## Licences
| What | Licence |
|---|---|
| Code, pixel font, stickers | [MIT](LICENSE) |
| Icons, mostly from [Tabler Icons](https://tabler.io/icons) | [MIT](licenses/Tabler-Icons-MIT.txt) |
| [Inter](https://rsms.me/inter/) font, for letters the pixel font lacks | [SIL Open Font License](licenses/Inter-OFL.txt) |
